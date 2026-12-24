// Reads the barcode on the back of an ID. Runs apart from the page, and gives up its own network access before it sees a picture.
importScripts('../lib/zxing/reader.js');
const ready = (async () => {
  const wasmBinary = await (await fetch('../lib/zxing/zxing_reader.wasm')).arrayBuffer();
  await ZXingWASM.prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
  for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'BroadcastChannel', 'indexedDB', 'caches']) try { Object.defineProperty(self, k, { value: undefined, configurable: false }); } catch { /* This browser doesn't have it. */ }
})();
onmessage = async ({ data: d }) => {
  try {
    await ready;
    const found = await ZXingWASM.readBarcodes(new ImageData(new Uint8ClampedArray(d.pixels), d.width, d.height), { formats: ['PDF417'], tryHarder: true, tryRotate: true, maxNumberOfSymbols: 1, textMode: 'Plain' });
    postMessage({ text: found.find(x => x.isValid)?.text || '' });
  } catch { postMessage({ failed: true }); }
};
