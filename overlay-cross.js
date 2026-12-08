const cv = document.getElementById('c'), ctx = cv.getContext('2d');
window.overlay.onData(cfg => window.drawCrosshair(ctx, cfg, cv.width, cv.height));
