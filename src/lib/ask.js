// Adret's own question box. Windows' confirm() leaves text fields unable to take the cursor
// after it closes, and prompt() does not exist in Electron, so neither is used anywhere.

/** "Delete this class? Tasks stay." → the question, and what it means. */
export function split(text) {
  const at = String(text).lastIndexOf("?");
  return at < 0 ? { title: String(text), detail: "" } : { title: text.slice(0, at + 1).trim(), detail: text.slice(at + 1).trim() };
}
/** The word on the button: what the question starts with. */
export function verb(text) {
  return /^(?:Delete|Remove|Unlink|Disconnect|Create|Sign out)\b/.exec(text)?.[0] || "Yes";
}
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
function open({ title, detail, yes, danger, field, only }) {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const no = make("button", { type: "button", className: "ghost", textContent: "Cancel", hidden: !!only });
    const ok = make("button", { type: "submit", className: danger ? "primary danger-fill" : "primary", textContent: yes });
    const input = field && make("input", { type: "text", maxLength: 120, placeholder: field });
    input?.setAttribute("aria-label", title);
    const form = make("form", { method: "dialog" }, make("h2", { textContent: title }), ...(detail ? [make("p", { textContent: detail })] : []), ...(input ? [input] : []), make("div", {}, no, ok));
    const box = make("dialog", { className: "sure-box" }, form);
    box.setAttribute("aria-label", title);
    let answer = input ? null : false;
    form.addEventListener("submit", (e) => { e.preventDefault(); answer = input ? input.value.trim() || null : true; box.close(); });
    no.addEventListener("click", () => box.close());
    box.addEventListener("mousedown", (e) => { if (e.target === box) box.close(); });
    // The page's own shortcuts must not see keys meant for this box.
    box.addEventListener("keydown", (e) => e.stopPropagation());
    box.addEventListener("close", () => { box.remove(); if (before?.isConnected) before.focus?.(); resolve(answer); }, { once: true });
    (document.querySelector(".app") || document.body).append(box);
    box.showModal();
    (input || ok).focus();
  });
}
/** Asks before something is done. Resolves to true or false. */
export const sure = (text, { yes = verb(text), danger = !/^(?:Create|Yes)$/.test(yes) } = {}) => open({ ...split(text), yes, danger });
/** Says one thing and waits for OK. */
export const tell = (text) => open({ title: text, detail: "", yes: "OK", danger: false, only: true });
/** Asks for one line of text. Resolves to null when cancelled or empty. */
export const askText = (title, { yes = "Create", placeholder = "Name", detail = "" } = {}) => open({ title, detail, yes, danger: false, field: placeholder });
