const $ = (id) => document.getElementById(id);
window.limit.onShow((info) => {
  $("head").textContent = `${info.label}: done for today`;
  $("sub").textContent = info.limit ? `${info.used} of ${info.limit} minutes used on this PC.` : "Set to 0 minutes a day on this PC.";
  $("next").hidden = !info.next;
  $("task").textContent = info.next || "";
  $("more").hidden = info.extensions < 1;
  $("more").textContent = `10 more minutes (${info.extensions} left)`;
  $("study").hidden = !info.study;
  $("back").onclick = () => window.limit.act(info.next ? "next" : "back");
  $("more").onclick = () => window.limit.act("more");
  $("study").onclick = () => window.limit.act("study");
  addEventListener("keydown", (e) => { if (e.key === "Escape") window.limit.act("back"); });
  $("back").focus();
});
