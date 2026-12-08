// Shared by the pages.

// The code is the last part of the URL: /s/<code> or /t/<code>.
const code = location.pathname.split("/").filter(Boolean)[1];

// Open a WebSocket that reconnects until the room ends (close code 4404). Returns a send function.
function connect(path, { onopen, onmessage, onended }) {
  let ws;
  function open() {
    ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + path);
    ws.onopen = () => onopen?.();
    ws.onmessage = (e) => onmessage(JSON.parse(e.data));
    ws.onclose = (e) => (e.code === 4404 ? onended() : setTimeout(open, 1000));
  }
  open();

  return (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));
}

const COPY_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CHECK_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;

// Fill a .link-box element: the link as plain text, plus a button that copies it.
function linkBox(box, path) {
  box.innerHTML = `<span></span><button type="button" aria-label="Copy link">${COPY_ICON}</button>`;
  box.querySelector("span").textContent = location.host + path;
  const button = box.querySelector("button");
  button.onclick = async () => {
    await navigator.clipboard.writeText(location.origin + path);
    button.innerHTML = CHECK_ICON;
    button.setAttribute("aria-label", "Copied");
    setTimeout(() => {
      button.innerHTML = COPY_ICON;
      button.setAttribute("aria-label", "Copy link");
    }, 1500);
  };
}

function showEnded(extra = "") {
  document.body.innerHTML = `<main><h1>This room has ended.</h1>${extra}</main>`;
}
