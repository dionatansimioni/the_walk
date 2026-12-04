// Carregamento da imagem aérea (swissIMAGE) no navegador: decodifica o JPEG embutido, gera a cadeia de
// mipmaps (para o solo distante não cintilar) e entrega os pixels para reconhecer florestas.

/** @returns {{levels: ImageBitmap[], rgb: {data: Uint8ClampedArray, width: number}}} */
export async function loadAlbedo(jpegBytes, mipLevels = 5) {
  const base = await createImageBitmap(new Blob([jpegBytes], { type: 'image/jpeg' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const levels = [base];
  for (let l = 1; l < mipLevels; l++) {
    const w = Math.max(1, base.width >> l), h = Math.max(1, base.height >> l);
    levels.push(await createImageBitmap(levels[l - 1], { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', colorSpaceConversion: 'none' }));
  }
  const cv = new OffscreenCanvas(base.width, base.height), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(base, 0, 0);
  const img = cx.getImageData(0, 0, base.width, base.height);
  return { levels, rgb: { data: img.data, width: base.width } };
}
