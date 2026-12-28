const $ = (id) => document.getElementById(id);
const leave = () => window.limit.act("back");

// Extra time is earned with a short puzzle; the PC checks the answers, not this page.
function ask(q) {
  if (q.done) return;
  const wrong = q.right === false;
  $("more").hidden = true;
  $("next").hidden = true;
  $("line").hidden = true;
  $("puzzle").hidden = false;
  $("note").textContent = wrong ? "Not quite. Here is a new one." : `Puzzle ${q.step} of ${q.of}`;
  $("ask").textContent = q.ask;
  $("choices").replaceChildren(...q.choices.map((choice) => {
    const b = document.createElement("button");
    b.textContent = choice;
    b.disabled = !!q.wait;
    b.onclick = async () => {
      for (const other of $("choices").children) other.disabled = true;
      ask(await window.limit.puzzle({ id: q.id, choice }));
    };
    return b;
  }));
  const ready = () => { for (const b of $("choices").children) b.disabled = false; $("choices").firstChild?.focus(); };
  if (q.wait) setTimeout(ready, q.wait); else ready();
}

window.limit.onShow((info) => {
  const line = globalThis.adretQuote(info.quotes);
  $("scene").innerHTML = globalThis.adretSummit({ share: info.day?.share });
  $("head").textContent = info.limit ? `${info.label} · ${info.used} of ${info.limit} min used today` : `${info.label} · blocked on this PC`;
  $("quote").textContent = line.text;
  $("by").textContent = line.by;
  $("next").hidden = !info.next && !info.day?.text;
  $("day").textContent = info.day?.text || "";
  $("task").textContent = info.next ? "Next: " + info.next : "";
  $("more").hidden = info.extensions < 1;
  $("more").textContent = `10 more minutes (${info.extensions} left)`;
  $("study").hidden = !info.study;
  $("back").onclick = () => window.limit.act(info.next ? "next" : "back");
  $("more").onclick = async () => ask(await window.limit.puzzle());
  $("study").onclick = () => window.limit.act("study");
  addEventListener("keydown", (e) => { if (e.key === "Escape") leave(); });
  $("back").focus();
});
