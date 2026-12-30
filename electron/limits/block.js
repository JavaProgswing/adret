const $ = (id) => document.getElementById(id);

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
      ask(await window.cover.puzzle({ id: q.id, choice }));
    };
    return b;
  }));
  const ready = () => { for (const b of $("choices").children) b.disabled = false; $("choices").firstChild?.focus(); };
  if (q.wait) setTimeout(ready, q.wait); else ready();
}

window.cover.onShow((info) => {
  const line = globalThis.adretQuote(info.quotes);
  $("scene").innerHTML = globalThis.adretSummit({ share: info.share });
  $("head").textContent = info.why;
  $("quote").textContent = line.text;
  $("by").textContent = line.by;
  $("next").hidden = !info.task && !info.note;
  $("day").textContent = info.note || "";
  $("task").textContent = info.task || "";
  const press = (name) => {
    for (const b of document.querySelectorAll(".block-actions button")) b.disabled = true;
    window.cover.act(name);
  };
  for (const [id, button] of [["back", info.main], ["other", info.other]]) {
    $(id).hidden = !button;
    if (button) { $(id).textContent = button.label; $(id).onclick = () => press(button.act); }
  }
  $("more").hidden = !info.puzzle;
  $("more").textContent = info.puzzle || "";
  $("more").onclick = async () => ask(await window.cover.puzzle());
  addEventListener("keydown", (e) => { if (e.key === "Escape") press("back"); });
  $("back").focus();
});
