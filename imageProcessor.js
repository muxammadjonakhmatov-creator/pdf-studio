export const ImageProcessor = {
  normalizeDataUrl(srcDataUrl, maxDim = 1800, quality = 0.86) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        const fullDataUrl = c.toDataURL('image/jpeg', quality);

        const tScale = Math.min(1, 320 / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * tScale));
        const th = Math.max(1, Math.round(h * tScale));
        const tc = document.createElement('canvas');
        tc.width = tw;
        tc.height = th;
        tc.getContext('2d').drawImage(c, 0, 0, tw, th);
        const thumbDataUrl = tc.toDataURL('image/jpeg', 0.72);

        const approxBytes = Math.round((fullDataUrl.length * 3) / 4);
        resolve({ fullDataUrl, thumbDataUrl, width: w, height: h, sizeBytes: approxBytes });
      };
      img.onerror = reject;
      img.src = srcDataUrl;
    });
  },

  fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  },

  createSamplePageDataUrl(index, prefix = 'Varaq') {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 848;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, c.width - 6, c.height - 6);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(48, 60, 260, 20);
    ctx.fillStyle = '#3B82F6';
    ctx.fillRect(48, 94, 140, 10);
    ctx.fillStyle = '#CBD5E1';
    for (let y = 148; y < 700; y += 30) {
      ctx.fillRect(48, y, y % 90 === 0 ? 340 : 490, 12);
    }
    ctx.fillStyle = '#EFF6FF';
    ctx.fillRect(48, 740, 190, 48);
    ctx.fillStyle = '#1D4ED8';
    ctx.font = 'bold 24px Inter, sans-serif';
    ctx.fillText(`${prefix} #${index}`, 66, 772);
    return c.toDataURL('image/jpeg', 0.85);
  }
};
