export const PdfEngine = {
  async buildFromPhotos(photos, { pageFormat = 'original', scanFilter = false, onProgress = () => {} }) {
    const { PDFDocument } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const total = photos.length;

    for (let i = 0; i < total; i++) {
      onProgress(i + 1, total);
      await new Promise(r => setTimeout(r, 0));

      const p = photos[i];
      const jpgBytes = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext('2d');
          if (scanFilter) {
            ctx.filter = 'grayscale(100%) contrast(135%) brightness(106%)';
          }
          ctx.drawImage(img, 0, 0);
          c.toBlob(blob => blob.arrayBuffer().then(resolve), 'image/jpeg', 0.85);
        };
        img.src = p.fullDataUrl;
      });

      const jpg = await pdfDoc.embedJpg(jpgBytes);
      if (pageFormat === 'a4') {
        const a4W = 595.28, a4H = 841.89;
        const page = pdfDoc.addPage([a4W, a4H]);
        const scale = Math.min(a4W / jpg.width, a4H / jpg.height);
        const drawW = jpg.width * scale;
        const drawH = jpg.height * scale;
        page.drawImage(jpg, {
          x: (a4W - drawW) / 2,
          y: (a4H - drawH) / 2,
          width: drawW,
          height: drawH
        });
      } else {
        const page = pdfDoc.addPage([jpg.width, jpg.height]);
        page.drawImage(jpg, { x: 0, y: 0, width: jpg.width, height: jpg.height });
      }
    }

    const pdfBytes = await pdfDoc.save();
    return pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength);
  },

  async compressPdf(arrayBuffer, { preset = 'balanced', grayscale = false, onProgress = () => {} }) {
    const scaleMap = { high: 1.4, balanced: 1.0, max: 0.72 };
    const qualityMap = { high: 0.78, balanced: 0.58, max: 0.40 };
    const scale = scaleMap[preset] || 1.0;
    const quality = qualityMap[preset] || 0.58;

    const srcDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
    const outDoc = await window.PDFLib.PDFDocument.create();
    const total = srcDoc.numPages;

    for (let i = 1; i <= total; i++) {
      onProgress(i, total);
      const page = await srcDoc.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');

      await page.render({ canvasContext: ctx, viewport }).promise;

      if (grayscale) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let k = 0; k < d.length; k += 4) {
          const gray = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
          d[k] = d[k + 1] = d[k + 2] = gray;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const jpgBytes = await new Promise(res =>
        canvas.toBlob(b => b.arrayBuffer().then(res), 'image/jpeg', quality)
      );
      const jpg = await outDoc.embedJpg(jpgBytes);
      const outPage = outDoc.addPage([jpg.width, jpg.height]);
      outPage.drawImage(jpg, { x: 0, y: 0, width: jpg.width, height: jpg.height });
    }

    const outBytes = await outDoc.save();
    return outBytes.buffer.slice(outBytes.byteOffset, outBytes.byteOffset + outBytes.byteLength);
  }
};
