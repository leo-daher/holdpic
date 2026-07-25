"use client";

import {
  ChangeEvent,
  DragEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AnalyticsConsent,
  enableAnalytics,
  getAnalyticsConsent,
  saveAnalyticsConsent,
  trackEvent,
} from "../src/analytics";

type Tool = "color" | "hide" | "reveal";
type PreviewMode = "feed" | "reveal";

const MAX_WORKING_EDGE = 1400;
const EXPORT_EDGE = 2432;

function drawEmptyPreview(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#0d0d0f";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 10]);
  ctx.strokeRect(32, 32, width - 64, height - 64);
  ctx.setLineDash([]);
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,.34)";
  ctx.font = "600 19px Arial";
  ctx.fillText("Sua imagem aparece aqui", width / 2, height / 2 - 4);
  ctx.font = "14px Arial";
  ctx.fillText("Envie uma foto para começar", width / 2, height / 2 + 24);
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<Uint8Array | null>(null);
  const isPaintingRef = useRef(false);

  const [fileName, setFileName] = useState("");
  const [imageReady, setImageReady] = useState(false);
  const [tool, setTool] = useState<Tool>("color");
  const [mode, setMode] = useState<PreviewMode>("feed");
  const [holding, setHolding] = useState(false);
  const [tolerance, setTolerance] = useState(38);
  const [brushSize, setBrushSize] = useState(56);
  const [selectedColor, setSelectedColor] = useState("#9a80ff");
  const [hiddenPercent, setHiddenPercent] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportReady, setExportReady] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState<AnalyticsConsent | null>(() => getAnalyticsConsent());

  useEffect(() => {
    if (analyticsConsent === "granted") void enableAnalytics();
  }, [analyticsConsent]);

  const renderPreview = useCallback(
    (forcedMode?: PreviewMode) => {
      const canvas = previewRef.current;
      const source = sourceCanvasRef.current;
      const mask = maskRef.current;
      if (!canvas) return;
      if (!source || !mask) {
        drawEmptyPreview(canvas);
        return;
      }

      const activeMode = forcedMode ?? (holding ? "reveal" : mode);
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const src = source.getContext("2d")?.getImageData(0, 0, source.width, source.height);
      if (!ctx || !src) return;

      const data = new Uint8ClampedArray(src.data);
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        if (activeMode === "feed") {
          data[i * 4 + 3] = 0;
        } else if ((i % source.width + Math.floor(i / source.width)) % 2 === 0) {
          data[i * 4 + 3] = 0;
        }
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.putImageData(new ImageData(data, source.width, source.height), 0, 0);
    },
    [holding, mode],
  );

  useEffect(() => {
    renderPreview();
  }, [renderPreview]);

  const updateHiddenPercent = useCallback(() => {
    const mask = maskRef.current;
    if (!mask) return setHiddenPercent(0);
    let hidden = 0;
    for (let i = 0; i < mask.length; i++) hidden += mask[i];
    setHiddenPercent(Math.round((hidden / mask.length) * 100));
  }, []);

  const loadFile = useCallback(
    (file?: File) => {
      if (!file || !file.type.startsWith("image/")) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_WORKING_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const source = document.createElement("canvas");
        source.width = width;
        source.height = height;
        const ctx = source.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, width, height);
        sourceCanvasRef.current = source;
        maskRef.current = new Uint8Array(width * height);
        setFileName(file.name);
        setImageReady(true);
        setMode("feed");
        setTool("color");
        setHiddenPercent(0);
        setExportReady(false);
        trackEvent("image_upload", {
          file_type: file.type || "unknown",
          file_size_mb: Number((file.size / 1_000_000).toFixed(1)),
          image_width: img.naturalWidth,
          image_height: img.naturalHeight,
        });
        URL.revokeObjectURL(url);
        requestAnimationFrame(() => renderPreview("feed"));
      };
      img.src = url;
    },
    [renderPreview],
  );

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => loadFile(event.target.files?.[0]);
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    loadFile(event.dataTransfer.files?.[0]);
  };

  const canvasPoint = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = previewRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width - 1, Math.floor(((event.clientX - rect.left) / rect.width) * canvas.width))),
      y: Math.max(0, Math.min(canvas.height - 1, Math.floor(((event.clientY - rect.top) / rect.height) * canvas.height))),
    };
  };

  const selectByColor = (x: number, y: number) => {
    const source = sourceCanvasRef.current;
    const mask = maskRef.current;
    const ctx = source?.getContext("2d", { willReadFrequently: true });
    if (!source || !mask || !ctx) return;
    const image = ctx.getImageData(0, 0, source.width, source.height);
    const at = (y * source.width + x) * 4;
    const target = [image.data[at], image.data[at + 1], image.data[at + 2]];
    setSelectedColor(`#${target.map((v) => v.toString(16).padStart(2, "0")).join("")}`);
    const limit = tolerance * tolerance * 3;
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      const dr = image.data[p] - target[0];
      const dg = image.data[p + 1] - target[1];
      const db = image.data[p + 2] - target[2];
      mask[i] = dr * dr + dg * dg + db * db <= limit ? 1 : 0;
    }
    updateHiddenPercent();
    renderPreview();
    trackEvent("color_select", { tolerance });
  };

  const paintMask = (x: number, y: number, value: 0 | 1) => {
    const source = sourceCanvasRef.current;
    const mask = maskRef.current;
    if (!source || !mask) return;
    const radius = (brushSize / 2) * (source.width / 760);
    const minX = Math.max(0, Math.floor(x - radius));
    const maxX = Math.min(source.width - 1, Math.ceil(x + radius));
    const minY = Math.max(0, Math.floor(y - radius));
    const maxY = Math.min(source.height - 1, Math.ceil(y + radius));
    const r2 = radius * radius;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        if ((px - x) ** 2 + (py - y) ** 2 <= r2) mask[py * source.width + px] = value;
      }
    }
    renderPreview();
  };

  const handleCanvasDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!imageReady) return inputRef.current?.click();
    const point = canvasPoint(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "color") selectByColor(point.x, point.y);
    else {
      isPaintingRef.current = true;
      paintMask(point.x, point.y, tool === "hide" ? 1 : 0);
    }
  };

  const handleCanvasMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isPaintingRef.current || tool === "color") return;
    const point = canvasPoint(event);
    if (point) paintMask(point.x, point.y, tool === "hide" ? 1 : 0);
  };

  const stopPainting = () => {
    if (isPaintingRef.current) updateHiddenPercent();
    isPaintingRef.current = false;
  };

  const clearMask = () => {
    maskRef.current?.fill(0);
    updateHiddenPercent();
    renderPreview();
    trackEvent("mask_clear");
  };

  const selectTool = (nextTool: Tool) => {
    setTool(nextTool);
    trackEvent("tool_select", { tool: nextTool });
  };

  const selectPreviewMode = (nextMode: PreviewMode) => {
    setMode(nextMode);
    trackEvent("preview_mode", { mode: nextMode });
  };

  const startHoldTest = () => {
    setHolding(true);
    trackEvent("hold_test", { hidden_percent: hiddenPercent });
  };

  const chooseAnalyticsConsent = async (value: AnalyticsConsent) => {
    saveAnalyticsConsent(value);
    setAnalyticsConsent(value);
    if (value === "granted") {
      await enableAnalytics();
      trackEvent("analytics_consent", { choice: "granted" });
    }
  };

  const exportPng = async () => {
    const source = sourceCanvasRef.current;
    const mask = maskRef.current;
    if (!source || !mask) return;
    setExporting(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const scale = EXPORT_EDGE / Math.max(source.width, source.height);
      const width = Math.round(source.width * scale);
      const height = Math.round(source.height * scale);
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = width;
      exportCanvas.height = height;
      const ctx = exportCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, width, height);
      const image = ctx.getImageData(0, 0, width, height);
      for (let y = 0; y < height; y++) {
        const sy = Math.min(source.height - 1, Math.floor(y / scale));
        for (let x = 0; x < width; x++) {
          const sx = Math.min(source.width - 1, Math.floor(x / scale));
          if (mask[sy * source.width + sx] && (x + y) % 2 === 0) {
            image.data[(y * width + x) * 4 + 3] = 0;
          }
        }
      }
      const UPNG = (await import("upng-js")).default;
      const png = UPNG.encode([image.data.buffer], width, height, 256);
      const blob = new Blob([png], { type: "image/png" });
      const link = document.createElement("a");
      link.download = `holdpic-${fileName.replace(/\.[^.]+$/, "") || "reveal"}.png`;
      link.href = URL.createObjectURL(blob);
      link.click();
      setExportReady(true);
      trackEvent("png_export", {
        hidden_percent: hiddenPercent,
        export_width: width,
        export_height: height,
      });
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } finally {
      setExporting(false);
    }
  };

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#" aria-label="HoldPic início">
          <span className="brand-mark">H</span>
          <span>HoldPic</span>
        </a>
        <div className="header-note"><span className="pulse" /> Feito para a trend do X</div>
        <a className="github-link" href="#how">Como funciona</a>
      </header>

      <section className="hero">
        <div className="eyebrow">TAP · HOLD · REVEAL</div>
        <h1>Esconda no feed.<br /><em>Revele ao segurar.</em></h1>
        <p>Crie a imagem que está viralizando no X em menos de um minuto. Grátis, sem login e sem enviar sua foto para nenhum servidor.</p>
      </section>

      <section className="studio" aria-label="Editor de imagem">
        <aside className="controls">
          <div className="panel-heading">
            <div><span className="step">01</span><h2>Sua imagem</h2></div>
            {imageReady && <button className="text-button" onClick={() => inputRef.current?.click()}>Trocar</button>}
          </div>
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleInput} />
          <div
            className={`dropzone ${dragging ? "dragging" : ""} ${imageReady ? "has-file" : ""}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") inputRef.current?.click(); }}
          >
            <span className="upload-icon">{imageReady ? "✓" : "↑"}</span>
            <strong>{imageReady ? fileName : "Solte uma imagem aqui"}</strong>
            <small>{imageReady ? "Imagem pronta para editar" : "ou clique para escolher · PNG, JPG, WEBP"}</small>
          </div>

          <div className={`edit-controls ${!imageReady ? "disabled" : ""}`}>
            <div className="panel-heading compact">
              <div><span className="step">02</span><h2>O que esconder?</h2></div>
              <button className="text-button" onClick={clearMask} disabled={!imageReady}>Limpar</button>
            </div>
            <div className="tool-grid">
              <button className={tool === "color" ? "active" : ""} onClick={() => selectTool("color")}><span>◉</span>Cor</button>
              <button className={tool === "hide" ? "active" : ""} onClick={() => selectTool("hide")}><span>✦</span>Esconder</button>
              <button className={tool === "reveal" ? "active" : ""} onClick={() => selectTool("reveal")}><span>◇</span>Revelar</button>
            </div>
            {tool === "color" ? (
              <div className="control-block">
                <div className="control-label">
                  <span>Toque na cor da imagem</span>
                  <span className="color-chip" style={{ background: selectedColor }} />
                </div>
                <label>
                  <span>Tolerância <b>{tolerance}%</b></span>
                  <input type="range" min="5" max="90" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
                </label>
                <p>Escolha uma cor no preview. Tons parecidos serão escondidos automaticamente.</p>
              </div>
            ) : (
              <div className="control-block">
                <label>
                  <span>Tamanho do pincel <b>{brushSize}px</b></span>
                  <input type="range" min="12" max="160" value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
                </label>
                <p>Pinte diretamente sobre o preview para ajustar a seleção.</p>
              </div>
            )}
            <div className="selection-meter">
              <span>Área escondida</span><b>{hiddenPercent}%</b>
              <div><i style={{ width: `${hiddenPercent}%` }} /></div>
            </div>
          </div>
        </aside>

        <div className="preview-column">
          <div className="preview-topbar">
            <div className="preview-switch" aria-label="Modo de preview">
              <button className={mode === "feed" ? "active" : ""} onClick={() => selectPreviewMode("feed")}>No feed</button>
              <button className={mode === "reveal" ? "active" : ""} onClick={() => selectPreviewMode("reveal")}>Revelada</button>
            </div>
            <span className="privacy">● Processado no seu dispositivo</span>
          </div>
          <div className="x-post">
            <div className="post-header">
              <div className="avatar">H</div>
              <div><strong>Você <span>●</span></strong><small>@seuperfil · agora</small></div>
              <b>•••</b>
            </div>
            <p className="post-copy">Tap and hold 👀</p>
            <div className={`canvas-wrap ${imageReady ? "ready" : ""}`}>
              <canvas
                ref={previewRef}
                width={760}
                height={680}
                onPointerDown={handleCanvasDown}
                onPointerMove={handleCanvasMove}
                onPointerUp={stopPainting}
                onPointerCancel={stopPainting}
                onPointerLeave={stopPainting}
                aria-label="Preview editável da imagem"
              />
              {imageReady && <span className="canvas-hint">{tool === "color" ? "Toque em uma cor para escondê-la" : tool === "hide" ? "Pinte o que deseja esconder" : "Pinte o que deseja recuperar"}</span>}
            </div>
            <div className="post-actions"><span>♡ <small>48</small></span><span>↻ <small>12</small></span><span>♡ <small>1,8 mil</small></span><span>▥ <small>82 mil</small></span><span>⌑</span></div>
          </div>

          <button
            className="hold-button"
            disabled={!imageReady}
            onPointerDown={startHoldTest}
            onPointerUp={() => setHolding(false)}
            onPointerLeave={() => setHolding(false)}
            onPointerCancel={() => setHolding(false)}
          >
            <span className="hold-icon">☝</span>
            <span><b>Segure para testar</b><small>Veja o que aparece ao manter pressionado</small></span>
          </button>

          <button className="export-button" onClick={exportPng} disabled={!imageReady || hiddenPercent === 0 || exporting}>
            <span>{exporting ? "Preparando PNG…" : "Baixar PNG para o X"}</span><b>↓</b>
          </button>
          <p className="export-note">Poste pelo <strong>x.com no navegador</strong>. O app do X pode remover a transparência.</p>
          {exportReady && (
            <div className="android-tip" role="status">
              <strong>Antes de testar no Android</strong>
              <p>Aguarde 2 minutos e confira por outra conta ou após reiniciar o X. Se o feed ainda mostrar tudo, alterne em <b>Configurações e privacidade → Acessibilidade, exibição e idiomas → Uso de dados</b> as opções <b>Economia de dados</b> e <b>Imagens em alta qualidade</b>.</p>
            </div>
          )}
        </div>
      </section>

      <section className="how" id="how">
        <div className="how-copy">
          <span className="eyebrow">COMO FUNCIONA</span>
          <h2>Uma ilusão feita de pixels.</h2>
          <p>O HoldPic cria uma malha transparente quase invisível. No feed, o X reduz a imagem e a área some. Ao abrir ou segurar, a resolução completa revela o detalhe escondido.</p>
        </div>
        <div className="steps">
          <article><span>1</span><h3>Envie</h3><p>Escolha qualquer foto ou ilustração.</p></article>
          <article><span>2</span><h3>Esconda</h3><p>Selecione uma cor ou use o pincel.</p></article>
          <article><span>3</span><h3>Viralize</h3><p>Baixe, poste e peça para segurarem.</p></article>
        </div>
      </section>

      <footer>
        <a className="brand" href="#"><span className="brand-mark">H</span><span>HoldPic</span></a>
        <p>Seu arquivo nunca sai do seu dispositivo.</p>
        <span><a href="./privacy.html">Privacidade</a> · Feito para criar surpresa, não enganar.</span>
      </footer>
      {analyticsConsent === null && (
        <aside className="consent-banner" aria-label="Preferências de métricas">
          <div>
            <strong>Métricas para melhorar o HoldPic</strong>
            <p>O Firebase Analytics mede visitas, origem e cliques. Sua imagem e o nome do arquivo nunca são enviados. <a href="./privacy.html">Saiba mais</a>.</p>
          </div>
          <div className="consent-actions">
            <button className="consent-essential" onClick={() => void chooseAnalyticsConsent("denied")}>Somente essenciais</button>
            <button className="consent-accept" onClick={() => void chooseAnalyticsConsent("granted")}>Aceitar métricas</button>
          </div>
        </aside>
      )}
    </main>
  );
}
