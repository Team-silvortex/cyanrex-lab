// Purely local preview and byte counts. No original file or network access.
import { blockSize, conversationCardLimit } from "./file-reference.js";
import { browserLimit } from "./file-output.js";

// Presentation and click handlers share a decision for the current selection.
// The original still needs a separate confirmation and a fresh workspace grant.
export function fileActions({ owner, card, cards, status }, picker) {
  const state = status?.state;
  const sender = owner === true && !!card;
  const receive = owner === false && !!card && state === "available";
  const browser = receive && card.entry.bytes <= browserLimit;
  const folder = receive && picker;
  return {
    add: owner === true && cards.length < conversationCardLimit,
    attach: sender && (state === "snapshot" || state === "reserved"),
    allow: sender && state === "published",
    revoke: sender && state === "available",
    browser,
    folder,
    keepProgress: folder && card.entry.bytes > blockSize,
    needsPicker: receive && !browser && !folder,
  };
}

function cover(canvas, data) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0,0,96,60);
  canvas.hidden = !data;
  if (!data) return;
  const bytes = atob(data), image = ctx.createImageData(96,60);
  for (let i=0; i<bytes.length; i+=2) {
    const rgb = (bytes.charCodeAt(i)<<8) | bytes.charCodeAt(i+1);
    image.data.set([(rgb>>11)*255/31, ((rgb>>5)&63)*255/63, (rgb&31)*255/31,255],i*2);
  }
  ctx.putImageData(image,0,0);
}

const units = ["B","KiB","MiB","GiB"];
export function quantity(size, locale) {
  const i = Math.min(3,Math.max(0,Math.floor(Math.log(Math.max(size,1))/Math.log(1024))));
  return (size/1024**i).toLocaleString(locale,{maximumFractionDigits:2})+" "+units[i];
}

export function cardView({ el, locale, t, show, update }) {
  function paint(card, sha, sending=false) {
    const entry = card?.entry;
    el("file-details").open = false;
    show("files-card",card);
    cover(el("file-cover"),entry?.cover);
    update("file-name",entry?.name);
    // Never collapse the text a sender is about to disclose.
    const long = !sending && entry?.note.length>96;
    show("file-annotation",long);
    el("file-annotation").open = false;
    update("file-note",long ? "" : entry?.note);
    update("file-long-note",long ? entry?.note : "");
    update("file-group",card?.title);
    update("file-fingerprint",entry?.chunksSha256);
    update("file-sha",sha);
    show("file-sha",sha);
    show("file-sha-label",sha);
    update("file-bytes",entry && quantity(entry.bytes,locale.value)+" · "+
      entry.bytes.toLocaleString(locale.value)+" "+t("bytes"));
  }

  function progress(s,n) {
    const total = s.card.entry.bytes;
    const meter = el("file-meter");
    meter.max = total || 1;
    meter.value = n;
    update("file-position",quantity(n,locale.value)+" / "+quantity(total,locale.value));
    show("file-progress",true);
  }

  return { paint, progress };
}
