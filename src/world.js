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

export const DETAIL_SIZE = 1024, DETAIL_LAYERS = 6;   // grama, cascalho, rocha, terra, madeira, casca

/** Texturas fotográficas de detalhe (CC0), empilhadas verticalmente num JPEG. Devolve [camada][mip]. */
export async function loadDetail(jpegBytes, layers = DETAIL_LAYERS, size = DETAIL_SIZE) {
  const blob = new Blob([jpegBytes], { type: 'image/jpeg' });
  const out = [];
  for (let l = 0; l < layers; l++) {
    const chain = [await createImageBitmap(blob, 0, l * size, size, size, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })];
    for (let s = size >> 1; s >= 1; s >>= 1) chain.push(await createImageBitmap(chain[chain.length - 1], { resizeWidth: s, resizeHeight: s, resizeQuality: 'high', colorSpaceConversion: 'none' }));
    out.push(chain);
  }
  return out;
}
