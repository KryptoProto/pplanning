// Runs apart from the page, so a damaged photo can't reach your plans.
importScripts('../lib/libheif.js');
let lib;
onmessage = async ({ data }) => {
  try {
    lib ||= await libheif();
    const image = new lib.HeifDecoder().decode(new Uint8Array(data))[0];
    const width = image.get_width(), height = image.get_height();
    if (width * height > 1e8) throw new Error();
    const pixels = await new Promise((ok, no) => image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, d => d ? ok(d.data) : no(new Error())));
    postMessage({ width, height, pixels: pixels.buffer }, [pixels.buffer]);
  } catch { postMessage(null); }
};
