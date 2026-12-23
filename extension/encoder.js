import { GIFEncoder, quantize, applyPalette } from "./vendor/gifenc.esm.js";

const gif = GIFEncoder();
self.onmessage = ({ data }) => {
  try {
    const { frame, width, height, delay, last } = data;
    const palette = quantize(frame, 256, { format: "rgb444" });
    if (palette.length === 1) palette.push([...palette[0]]);
    const pixels = applyPalette(frame, palette, "rgb444");
    gif.writeFrame(pixels, width, height, { palette, delay, repeat: 0 });
    if (last) {
      gif.finish();
      const bytes = gif.bytesView();
      self.postMessage({ bytes }, [bytes.buffer]);
    } else self.postMessage({});
  } catch (e) { self.postMessage({ error: e.message }); }
};
