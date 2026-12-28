"""Adret Sentinel worker: listen on the microphone, keep only stretches of
speech in Indian languages, and save each one as audio + transcript.

Pipeline (all local, nothing leaves the machine):
  mic 16 kHz mono -> Silero VAD per 32 ms frame -> segment = pre-roll buffer
  + speech + post-roll buffer -> faster-whisper language ID restricted to the
  Indian set (+ English if asked) -> save <out>/<date>/<time>_<lang>.flac,
  .json (metadata + timed segments) and .txt, and append to index.jsonl.

Capture never waits on transcription: closed segments go to a queue that a
second thread drains. Talks to Adret over stdout, one JSON object per line.
Stop by writing "stop" to stdin, closing stdin, or terminating the process.
"""
import argparse
import datetime as dt
import json
import os
import queue
import re
import sys
import threading
import time
from collections import deque

import numpy as np

SR = 16000
FRAME = 512  # Silero VAD frame at 16 kHz (32 ms)

# Whisper language codes for Indian languages it can identify. Odia and a few
# scheduled languages are absent from Whisper; they fall back to the closest
# detected code or are missed.
INDIC = {
    "hi": "Hindi", "bn": "Bengali", "ta": "Tamil", "te": "Telugu", "mr": "Marathi",
    "gu": "Gujarati", "kn": "Kannada", "ml": "Malayalam", "pa": "Punjabi", "ur": "Urdu",
    "as": "Assamese", "ne": "Nepali", "sa": "Sanskrit", "sd": "Sindhi",
}


def emit(event, **data):
    data["event"] = event
    data["at"] = dt.datetime.now().isoformat(timespec="seconds")
    sys.stdout.write(json.dumps(data, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def parse_args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", required=True, help="Folder for saved clips (a dated subfolder per day)")
    p.add_argument("--pre", type=float, default=2.5, help="Seconds kept before speech starts")
    p.add_argument("--post", type=float, default=2.5, help="Seconds kept after speech ends")
    p.add_argument("--min-speech", type=float, default=0.8, help="Ignore segments with less voiced audio than this")
    p.add_argument("--max-segment", type=float, default=90.0, help="Split very long speech into parts of this length")
    p.add_argument("--threshold", type=float, default=0.5, help="Silero VAD speech probability threshold")
    p.add_argument("--model", default="small", help="faster-whisper model name or path")
    p.add_argument("--device", default="cpu", choices=["cpu", "cuda", "auto"])
    p.add_argument("--keep-english", action="store_true", help="Also keep speech identified as English")
    p.add_argument("--indic-floor", type=float, default=0.25,
                   help="Keep English-labelled clips when Indian languages together score at least this (code-mixed speech)")
    p.add_argument("--translate", action="store_true", help="Also store an English translation")
    p.add_argument("--models-dir", default=None, help="Where to download models that aren't cached (default: <out>/models)")
    p.add_argument("--input-device", default=None, help="sounddevice input device name or index")
    p.add_argument("--max-minutes", type=float, default=0, help="Stop on its own after this many minutes (0 = no limit)")
    return p.parse_args()


class Segmenter:
    """Turns a stream of (frame, speech_prob) into closed speech segments."""

    def __init__(self, args):
        self.args = args
        self.pre = deque(maxlen=max(1, int(args.pre * SR / FRAME)))
        self.post_frames = max(1, int(args.post * SR / FRAME))
        self.max_frames = int(args.max_segment * SR / FRAME)
        self.open = None  # dict(frames=[], voiced=int, silence=int, started=float)
        self.run = 0      # consecutive speech frames while idle

    def push(self, frame, prob, now):
        speech = prob >= self.args.threshold
        if self.open is None:
            self.run = self.run + 1 if speech else 0
            self.pre.append(frame)
            if self.run >= 3:  # ~96 ms of speech starts a segment
                frames = list(self.pre)
                self.open = {"frames": frames, "voiced": self.run, "silence": 0,
                             "started": now - len(frames) * FRAME / SR}
                self.pre.clear()
                self.run = 0
            return None
        seg = self.open
        seg["frames"].append(frame)
        if speech:
            seg["voiced"] += 1
            seg["silence"] = 0
        else:
            seg["silence"] += 1
        if seg["silence"] >= self.post_frames or len(seg["frames"]) >= self.max_frames:
            return self.close(now, split=len(seg["frames"]) >= self.max_frames and seg["silence"] < self.post_frames)
        return None

    def close(self, now, split=False):
        seg, self.open = self.open, None
        if seg is None:
            return None
        if split:
            # Long continuous speech: carry the tail over as the next part's pre-roll.
            for f in seg["frames"][-self.pre.maxlen:]:
                self.pre.append(f)
        voiced = seg["voiced"] * FRAME / SR
        if voiced < self.args.min_speech:
            return None
        return {"audio": np.concatenate(seg["frames"]), "started": seg["started"], "voiced": voiced}


class Transcriber(threading.Thread):
    def __init__(self, args, jobs, stats):
        super().__init__(daemon=True)
        self.args, self.jobs, self.stats = args, jobs, stats
        self.model = None

    def open_model(self, WhisperModel, name, device, compute):
        kw = dict(device=device, compute_type=compute, cpu_threads=max(2, (os.cpu_count() or 4) // 2))
        # Offline first: a cached model must never trigger a network check or
        # a re-download (which also fails outright on a full system drive).
        local_error = None
        for extra in ({}, {"download_root": self.args.models_dir}):
            try:
                return WhisperModel(name, local_files_only=True, **extra, **kw)
            except Exception as exc:
                # Out of memory is not a "missing model": downloading won't help.
                if "malloc" in str(exc) or isinstance(exc, MemoryError):
                    raise RuntimeError("not enough free memory to load the model") from None
                local_error = local_error or exc
        os.makedirs(self.args.models_dir, exist_ok=True)
        emit("info", message=f"Downloading speech model '{name}' to {self.args.models_dir}")
        try:
            return WhisperModel(name, download_root=self.args.models_dir, **kw)
        except Exception as exc:
            raise RuntimeError(f"not cached ({type(local_error).__name__}) and download failed: {str(exc)[:160]}") from None

    def load(self):
        from faster_whisper import WhisperModel
        device = self.args.device
        if device == "auto":
            try:
                import ctranslate2
                device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
            except Exception:
                device = "cpu"
        compute = "float16" if device == "cuda" else "int8"
        # Low memory (e.g. a training job holding RAM) can stop the configured
        # model from loading; step down rather than give up.
        ladder = [self.args.model] + [m for m in ("small", "base", "tiny") if m != self.args.model and
                                      ["tiny", "base", "small", "medium", "large-v3"].index(m) <
                                      (["tiny", "base", "small", "medium", "large-v3"].index(self.args.model)
                                       if self.args.model in ("tiny", "base", "small", "medium", "large-v3") else 3)]
        last = None
        for name in ladder:
            t = time.perf_counter()
            try:
                self.model = self.open_model(WhisperModel, name, device, compute)
            except Exception as exc:
                last = exc
                emit("info", message=f"Model {name} did not load ({exc}); trying a smaller one")
                continue
            self.loaded = name
            emit("model", name=name, device=device, seconds=round(time.perf_counter() - t, 2), fallback=name != self.args.model)
            return
        raise last

    def run(self):
        try:
            self.load()
        except Exception as exc:  # model missing / CUDA libs absent
            emit("error", message=f"Could not load speech model: {exc}")
            return
        while True:
            job = self.jobs.get()
            if job is None:
                return
            try:
                self.handle(job)
            except Exception as exc:
                emit("error", message=f"Transcription failed: {exc}")
            finally:
                self.stats["queue"] = self.jobs.qsize()

    def handle(self, job):
        audio = job["audio"].astype(np.float32)
        lang, lang_prob, all_probs = self.model.detect_language(audio)
        probs = dict(all_probs or [])
        indic_score = sum(probs.get(code, 0.0) for code in INDIC)
        top_indic = max(INDIC, key=lambda c: probs.get(c, 0.0))
        # Code-mixed speech (Hinglish etc.) is often labelled English; when the
        # Indian languages together score high enough, decode it as the most
        # likely of them - decoding it as English tends to return nothing.
        if lang in INDIC:
            decode = lang
        elif lang == "en" and indic_score >= self.args.indic_floor:
            decode = top_indic
        elif lang == "en" and self.args.keep_english:
            decode = "en"
        else:
            self.stats["skipped"] += 1
            emit("skipped", language=lang, language_prob=round(lang_prob, 3),
                 indic_score=round(indic_score, 3), seconds=round(len(audio) / SR, 1))
            return
        segments, _ = self.model.transcribe(
            audio, language=decode, beam_size=3, temperature=(0.0, 0.2, 0.4),
            condition_on_previous_text=False, vad_filter=False, task="transcribe")
        # Whisper's own silence rule: drop a segment only when it both looks
        # like no speech and decoded with low confidence (VAD already found voice).
        parts = [s for s in segments if not (s.no_speech_prob > 0.6 and s.avg_logprob < -1.0)]
        # A compression ratio above 2.4 is Whisper's sign of a repetition loop
        # ("hai hai hai ..."); such text is noise, not a transcript. The audio
        # is still worth keeping, flagged as unclear.
        looping = [s for s in parts if s.compression_ratio > 2.4]
        parts = [s for s in parts if s.compression_ratio <= 2.4]
        text = " ".join(s.text.strip() for s in parts).strip()
        # Shorter loops slip under the ratio ("बढ़गगगगगग"): no word repeats a
        # letter five times, so cut such runs back to one.
        text = re.sub(r"(\S)\1{4,}", r"\1", text)
        unclear = not text
        if unclear and not looping:
            self.stats["skipped"] += 1
            emit("skipped", language=decode, reason="no confident words", seconds=round(len(audio) / SR, 1))
            return
        job["unclear"] = unclear
        info = type("Info", (), {"language_probability": lang_prob, "detected": lang})()
        lang = decode
        translation = None
        if self.args.translate and lang != "en":
            tsegs, _ = self.model.transcribe(audio, language=lang, task="translate", beam_size=3,
                                             temperature=(0.0, 0.2, 0.4), condition_on_previous_text=False)
            translation = " ".join(s.text.strip() for s in tsegs).strip() or None
        self.save(job, audio, lang, info, probs, indic_score, parts, text, translation)

    def save(self, job, audio, lang, info, probs, indic_score, parts, text, translation):
        import soundfile as sf
        started = dt.datetime.fromtimestamp(job["started"])
        day = os.path.join(self.args.out, started.strftime("%Y-%m-%d"))
        os.makedirs(day, exist_ok=True)
        seconds = len(audio) / SR
        base = f"{started.strftime('%H%M%S')}_{lang}_{int(round(seconds))}s"
        path = os.path.join(day, base)
        n = 1
        while os.path.exists(path + ".flac"):
            n += 1
            path = os.path.join(day, f"{base}_{n}")
        sf.write(path + ".flac", np.clip(audio, -1, 1), SR, format="FLAC", subtype="PCM_16")
        top = sorted(probs.items(), key=lambda kv: kv[1], reverse=True)[:5]
        meta = {
            "file": os.path.basename(path) + ".flac",
            "started_at": started.isoformat(timespec="seconds"),
            "ended_at": (started + dt.timedelta(seconds=seconds)).isoformat(timespec="seconds"),
            "seconds": round(seconds, 2),
            "voiced_seconds": round(job["voiced"], 2),
            "language": lang,
            "language_name": INDIC.get(lang, "English" if lang == "en" else lang),
            "language_prob": round(info.language_probability, 3),
            "detected_as": info.detected,
            "indic_score": round(indic_score, 3),
            "top_languages": [[k, round(v, 3)] for k, v in top],
            "text": text,
            "unclear": bool(job.get("unclear")),
            "translation": translation,
            "segments": [{"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()} for s in parts],
            "buffer": {"pre": self.args.pre, "post": self.args.post},
            "model": getattr(self, "loaded", self.args.model),
        }
        with open(path + ".json", "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        with open(path + ".txt", "w", encoding="utf-8") as f:
            f.write(f"{meta['started_at']}  {meta['language_name']} ({meta['language_prob']:.0%})  {meta['seconds']:.0f}s\n\n{text or '[speech detected, words unclear]'}\n")
            if translation:
                f.write(f"\n[English]\n{translation}\n")
        with open(os.path.join(day, "index.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({k: meta[k] for k in ("file", "started_at", "seconds", "language", "language_prob", "text", "unclear", "translation")}, ensure_ascii=False) + "\n")
        self.stats["saved"] += 1
        emit("segment", path=path + ".flac", **{k: meta[k] for k in ("started_at", "seconds", "language", "language_name", "language_prob", "text", "unclear", "translation")})


def main():
    # Transcripts are often Devanagari/Tamil/etc.; the Windows console code
    # page would crash the first print.
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdin.reconfigure(encoding="utf-8")
    args = parse_args()
    args.models_dir = args.models_dir or os.path.join(args.out, "models")
    os.makedirs(args.out, exist_ok=True)
    import sounddevice as sd
    import torch
    from silero_vad import load_silero_vad

    torch.set_num_threads(1)
    vad = load_silero_vad()
    frames = queue.Queue(maxsize=2000)
    jobs = queue.Queue()
    stats = {"saved": 0, "skipped": 0, "queue": 0, "dropped": 0}
    stop = threading.Event()

    def on_audio(indata, _frames, _time, status):
        if status and status.input_overflow:
            stats["dropped"] += 1
        try:
            frames.put_nowait(indata[:, 0].copy())
        except queue.Full:
            stats["dropped"] += 1

    def watch_stdin():
        for line in sys.stdin:
            if line.strip().lower() == "stop":
                break
        stop.set()

    threading.Thread(target=watch_stdin, daemon=True).start()
    worker = Transcriber(args, jobs, stats)
    worker.start()
    seg = Segmenter(args)
    device = args.input_device
    if device is not None and device.isdigit():
        device = int(device)
    started = time.time()
    last_status = 0.0
    level = 0.0
    try:
        with sd.InputStream(samplerate=SR, channels=1, dtype="float32", blocksize=FRAME, device=device, callback=on_audio):
            name = sd.query_devices(device, kind="input")["name"]
            emit("listening", device=name, out=os.path.abspath(args.out), pre=args.pre, post=args.post)
            while not stop.is_set():
                try:
                    frame = frames.get(timeout=0.5)
                except queue.Empty:
                    continue
                if len(frame) != FRAME:
                    continue
                with torch.inference_mode():
                    prob = float(vad(torch.from_numpy(frame), SR).item())
                now = time.time()
                level = 0.9 * level + 0.1 * float(np.sqrt(np.mean(frame ** 2)))
                closed = seg.push(frame, prob, now)
                if closed:
                    jobs.put(closed)
                    stats["queue"] = jobs.qsize()
                    emit("captured", seconds=round(len(closed["audio"]) / SR, 1), voiced=round(closed["voiced"], 1))
                if now - last_status >= 2:
                    last_status = now
                    emit("status", speaking=seg.open is not None, level=round(level, 4), **stats)
                if args.max_minutes and now - started >= args.max_minutes * 60:
                    emit("info", message="Reached the time limit")
                    break
    except Exception as exc:
        emit("error", message=f"Microphone error: {exc}")
    finally:
        tail = seg.close(time.time())
        if tail:
            jobs.put(tail)
        jobs.put(None)
        emit("stopping", pending=jobs.qsize() - 1)
        worker.join(timeout=600)
        emit("stopped", **stats)


if __name__ == "__main__":
    main()
