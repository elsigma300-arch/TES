const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const fpsCounter = document.getElementById("fps-counter");

// ===== OFFSCREEN CANVASES (CACHE UTAMA) =====
// Offscreen Canvas untuk Layer 1 (Pixel Blur)
const offscreenCanvas = document.createElement("canvas");
const offscreenCtx = offscreenCanvas.getContext("2d");

// Offscreen Canvas untuk Layer 3 (Thermal Look Up Buffer - Hemat Memory)
const thermalCanvas = document.createElement("canvas");
const thermalCtx = thermalCanvas.getContext("2d");

// ===== CONSTANTS & STYLING =====
const CONNECTOR_STYLE = { color: "rgba(255, 255, 255, 0.30)", lineWidth: 2 };
const LANDMARK_STYLE  = { color: "#ffffff", fillColor: "#ffffff", radius: 2.5 };

// Buffer temporer untuk mencegah pembuatan objek baru setiap frame (GC Optimization)
const targetPos = { x: 0, y: 0 };

// ===== STATE LAYER 1 (UTAMA) =====
let lastTime = performance.now();
let frameCount = 0;
let fps = 0;
let globalTime = 0;

const hudFrame = {
    topLeft:     { x: 0, y: 0, targetX: 0, targetY: 0 },
    bottomLeft:  { x: 0, y: 0, targetX: 0, targetY: 0 },
    topRight:    { x: 0, y: 0, targetX: 0, targetY: 0 },
    bottomRight: { x: 0, y: 0, targetX: 0, targetY: 0 },
    opacity: 0, 
    isValid: false
};

// ===== STATE LAYER 2 (FROSTED GLASS) =====
const hudFrameLayer2 = {
    topLeft:     { x: 0, y: 0, targetX: 0, targetY: 0 }, // Left Index (8)
    bottomLeft:  { x: 0, y: 0, targetX: 0, targetY: 0 }, // Left Middle (12)
    topRight:    { x: 0, y: 0, targetX: 0, targetY: 0 }, // Right Index (8)
    bottomRight: { x: 0, y: 0, targetX: 0, targetY: 0 }, // Right Middle (12)
    opacity: 0, 
    isValid: false
};

// ===== STATE LAYER 3 (THERMAL VISION - FEATURE BARU) =====
const hudFrameLayer3 = {
    topLeft:     { x: 0, y: 0, targetX: 0, targetY: 0 }, // Left Middle (12)
    bottomLeft:  { x: 0, y: 0, targetX: 0, targetY: 0 }, // Left Pinky (20)
    topRight:    { x: 0, y: 0, targetX: 0, targetY: 0 }, // Right Middle (12)
    bottomRight: { x: 0, y: 0, targetX: 0, targetY: 0 }, // Right Pinky (20)
    opacity: 0, 
    isValid: false
};

// 1. MEDIAPIPE HANDS INITIALIZATION
const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
});

hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 0,
    minDetectionConfidence: 0.5, 
    minTrackingConfidence: 0.5
});

hands.onResults(onHandResults);

// 2. NATIVE WEBCAM ENGINE
async function initWebcam() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 640 },
                height: { ideal: 360 },
                frameRate: { ideal: 45 }
            },
            audio: false
        });
        video.srcObject = stream;
        video.play();
        
        video.onloadedmetadata = () => {
            requestAnimationFrame(renderLoop);
        };
    } catch (err) {
        console.error("Gagal mengakses webcam: ", err);
        fpsCounter.innerText = "SYS_ERROR: NO_WEBCAM";
    }
}

// 3. ASYNCHRONOUS PROCESSING LOOP
let isProcessingHand = false;

async function renderLoop() {
    if (video.readyState >= 2) {
        if (!isProcessingHand) {
            isProcessingHand = true;
            hands.send({ image: video }).then(() => {
                isProcessingHand = false;
            }).catch(() => {
                isProcessingHand = false;
            });
        }
    }
    
    drawVisualsOnly();

    // PERFORMANCE COUNTER ENGINE
    frameCount++;
    const now = performance.now();
    globalTime = now * 0.002; 
    if (now - lastTime >= 1000) {
        fps = frameCount;
        frameCount = 0;
        lastTime = now;
        fpsCounter.innerText = `SYS_FPS: ${fps}`;
    }

    requestAnimationFrame(renderLoop);
}

// ===== ADAPTIVE LERP ENGINE =====
function adaptiveLerp(current, target) {
    const dx = target.x - current.x;
    const dy = target.y - current.y;
    const distSq = dx * dx + dy * dy;
    
    let lerpFactor = 0.35; 
    if (distSq < 25) {        
        lerpFactor = 0.15; 
    } else if (distSq > 400) { 
        lerpFactor = 0.75; 
    }

    current.x += dx * lerpFactor;
    current.y += dy * lerpFactor;
}

// 4. MEDIAPIPE CALLBACK
let latestResults = null;
function onHandResults(results) {
    latestResults = results;
}

// 5. SEPARATE RENDERING PIPELINE
function drawVisualsOnly() {
    if (video.videoWidth && video.videoHeight) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
        }
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let leftHand = null;
    let rightHand = null;

    if (latestResults && latestResults.multiHandLandmarks && latestResults.multiHandedness) {
        const landmarksList = latestResults.multiHandLandmarks;
        const handednessList = latestResults.multiHandedness;
        const len = landmarksList.length;

        for (let index = 0; index < len; index++) {
            const landmarks = landmarksList[index];
            const label = handednessList[index].label;
            
            drawConnectors(ctx, landmarks, HAND_CONNECTIONS, CONNECTOR_STYLE);
            drawLandmarks(ctx, landmarks, LANDMARK_STYLE);

            if (label === "Left") leftHand = landmarks;
            if (label === "Right") rightHand = landmarks;
        }
    }

    // --- KOORDINAT LAYER 1: Left Index/Thumb + Right Index/Thumb ---
    if (leftHand && rightHand) {
        hudFrame.isValid = true;
        hudFrame.topLeft.targetX     = leftHand[8].x * canvas.width;  
        hudFrame.topLeft.targetY     = leftHand[8].y * canvas.height;
        hudFrame.bottomLeft.targetX  = leftHand[4].x * canvas.width;  
        hudFrame.bottomLeft.targetY  = leftHand[4].y * canvas.height;
        hudFrame.topRight.targetX    = rightHand[8].x * canvas.width; 
        hudFrame.topRight.targetY    = rightHand[8].y * canvas.height;
        hudFrame.bottomRight.targetX = rightHand[4].x * canvas.width; 
        hudFrame.bottomRight.targetY = rightHand[4].y * canvas.height;
        
        hudFrame.opacity = Math.min(1, hudFrame.opacity + 0.2); 
    } else {
        hudFrame.isValid = false;
        hudFrame.opacity = Math.max(0, hudFrame.opacity - 0.15); 
    }

    // --- KOORDINAT LAYER 2: Left Index/Middle + Right Index/Middle ---
    if (leftHand && rightHand) {
        hudFrameLayer2.isValid = true;
        hudFrameLayer2.topLeft.targetX     = leftHand[8].x * canvas.width;   
        hudFrameLayer2.topLeft.targetY     = leftHand[8].y * canvas.height;
        hudFrameLayer2.bottomLeft.targetX  = leftHand[12].x * canvas.width;  
        hudFrameLayer2.bottomLeft.targetY  = leftHand[12].y * canvas.height;
        hudFrameLayer2.topRight.targetX    = rightHand[8].x * canvas.width;  
        hudFrameLayer2.topRight.targetY    = rightHand[8].y * canvas.height;
        hudFrameLayer2.bottomRight.targetX = rightHand[12].x * canvas.width; 
        hudFrameLayer2.bottomRight.targetY = rightHand[12].y * canvas.height;
        
        hudFrameLayer2.opacity = Math.min(1, hudFrameLayer2.opacity + 0.18); 
    } else {
        hudFrameLayer2.isValid = false;
        hudFrameLayer2.opacity = Math.max(0, hudFrameLayer2.opacity - 0.05); 
    }

    // --- KOORDINAT LAYER 3 (BARU): Left Middle/Pinky + Right Middle/Pinky ---
    if (leftHand && rightHand) {
        hudFrameLayer3.isValid = true;
        hudFrameLayer3.topLeft.targetX     = leftHand[12].x * canvas.width;  // Left Middle (12)
        hudFrameLayer3.topLeft.targetY     = leftHand[12].y * canvas.height;
        hudFrameLayer3.bottomLeft.targetX  = leftHand[20].x * canvas.width;  // Left Pinky (20)
        hudFrameLayer3.bottomLeft.targetY  = leftHand[20].y * canvas.height;
        hudFrameLayer3.topRight.targetX    = rightHand[12].x * canvas.width; // Right Middle (12)
        hudFrameLayer3.topRight.targetY    = rightHand[12].y * canvas.height;
        hudFrameLayer3.bottomRight.targetX = rightHand[20].x * canvas.width; // Right Pinky (20)
        hudFrameLayer3.bottomRight.targetY = rightHand[20].y * canvas.height;
        
        hudFrameLayer3.opacity = Math.min(1, hudFrameLayer3.opacity + 0.18); 
    } else {
        hudFrameLayer3.isValid = false;
        // Smooth Fade Out ~200-300ms
        hudFrameLayer3.opacity = Math.max(0, hudFrameLayer3.opacity - 0.05); 
    }

    // --- DRAW CYCLE LAYER 1 ---
    if (hudFrame.opacity > 0) {
        targetPos.x = hudFrame.topLeft.targetX;     targetPos.y = hudFrame.topLeft.targetY;
        adaptiveLerp(hudFrame.topLeft, targetPos);
        targetPos.x = hudFrame.bottomLeft.targetX;  targetPos.y = hudFrame.bottomLeft.targetY;
        adaptiveLerp(hudFrame.bottomLeft, targetPos);
        targetPos.x = hudFrame.topRight.targetX;    targetPos.y = hudFrame.topRight.targetY;
        adaptiveLerp(hudFrame.topRight, targetPos);
        targetPos.x = hudFrame.bottomRight.targetX; targetPos.y = hudFrame.bottomRight.targetY;
        adaptiveLerp(hudFrame.bottomRight, targetPos);
        
        renderCyberHUDFrame();
    }

    // --- DRAW CYCLE LAYER 2 ---
    if (hudFrameLayer2.opacity > 0) {
        targetPos.x = hudFrameLayer2.topLeft.targetX;     targetPos.y = hudFrameLayer2.topLeft.targetY;
        adaptiveLerp(hudFrameLayer2.topLeft, targetPos);
        targetPos.x = hudFrameLayer2.bottomLeft.targetX;  targetPos.y = hudFrameLayer2.bottomLeft.targetY;
        adaptiveLerp(hudFrameLayer2.bottomLeft, targetPos);
        targetPos.x = hudFrameLayer2.topRight.targetX;    targetPos.y = hudFrameLayer2.topRight.targetY;
        adaptiveLerp(hudFrameLayer2.topRight, targetPos);
        targetPos.x = hudFrameLayer2.bottomRight.targetX; targetPos.y = hudFrameLayer2.bottomRight.targetY;
        adaptiveLerp(hudFrameLayer2.bottomRight, targetPos);
        
        renderFrostedGlassHUDFrame();
    }

    // --- DRAW CYCLE LAYER 3 (THERMAL VISION - FITUR BARU) ---
    if (hudFrameLayer3.opacity > 0) {
        targetPos.x = hudFrameLayer3.topLeft.targetX;     targetPos.y = hudFrameLayer3.topLeft.targetY;
        adaptiveLerp(hudFrameLayer3.topLeft, targetPos);
        targetPos.x = hudFrameLayer3.bottomLeft.targetX;  targetPos.y = hudFrameLayer3.bottomLeft.targetY;
        adaptiveLerp(hudFrameLayer3.bottomLeft, targetPos);
        targetPos.x = hudFrameLayer3.topRight.targetX;    targetPos.y = hudFrameLayer3.topRight.targetY;
        adaptiveLerp(hudFrameLayer3.topRight, targetPos);
        targetPos.x = hudFrameLayer3.bottomRight.targetX; targetPos.y = hudFrameLayer3.bottomRight.targetY;
        adaptiveLerp(hudFrameLayer3.bottomRight, targetPos);
        
        renderThermalHUDFrame();
    }

    renderWatermark();
}

// ===== RENDER LAYER 1: CYBER HUD FRAME =====
function renderCyberHUDFrame() {
    ctx.save();
    ctx.globalAlpha = hudFrame.opacity;

    const pTL = hudFrame.topLeft;
    const pBL = hudFrame.bottomLeft;
    const pTR = hudFrame.topRight;
    const pBR = hudFrame.bottomRight;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pTL.x, pTL.y);
    ctx.lineTo(pTR.x, pTR.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pBL.x, pBL.y);
    ctx.closePath();
    ctx.clip(); 

    const pixelSize = 32; 
    const offWidth = Math.max(1, (canvas.width / pixelSize) | 0);
    const offHeight = Math.max(1, (canvas.height / pixelSize) | 0);

    if (offscreenCanvas.width !== offWidth || offscreenCanvas.height !== offHeight) {
        offscreenCanvas.width = offWidth;
        offscreenCanvas.height = offHeight;
        offscreenCtx.imageSmoothingEnabled = false;
    }
    
    offscreenCtx.drawImage(video, 0, 0, offWidth, offHeight);
    
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offscreenCanvas, 0, 0, canvas.width, canvas.height);
    
    ctx.fillStyle = "rgba(0, 102, 255, 0.05)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    const scanlineY = (performance.now() * 0.08) % canvas.height;
    ctx.strokeStyle = "rgba(0, 240, 255, 0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, scanlineY);
    ctx.lineTo(canvas.width, scanlineY);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.2;
    ctx.shadowBlur = 4;
    ctx.shadowColor = "#ffffff";

    ctx.beginPath();
    ctx.moveTo(pTL.x, pTL.y);
    ctx.lineTo(pTR.x, pTR.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pBL.x, pBL.y);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.2;
    ctx.shadowBlur = 4;
    ctx.shadowColor = "#ffffff";
    
    const dx = pTR.x - pTL.x;
    const dy = pTR.y - pTL.y;
    const avgDist = Math.sqrt(dx * dx + dy * dy) * 0.12;
    const len = Math.max(12, Math.min(28, avgDist)); 

    ctx.beginPath();
    ctx.moveTo(pTL.x + len, pTL.y); ctx.lineTo(pTL.x, pTL.y); ctx.lineTo(pTL.x, pTL.y + len);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pTR.x - len, pTR.y); ctx.lineTo(pTR.x, pTR.y); ctx.lineTo(pTR.x, pTR.y + len);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pBR.x - len, pBR.y); ctx.lineTo(pBR.x, pBR.y); ctx.lineTo(pBR.x, pBR.y - len);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pBL.x + len, pBL.y); ctx.lineTo(pBL.x, pBL.y); ctx.lineTo(pBL.x, pBL.y - len);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px monospace";
    
    ctx.save();
    ctx.translate(pTL.x, pTL.y - 8);
    ctx.scale(-1, 1); 
    ctx.fillText("RZ PROJECT", -100, 0); 
    ctx.restore();

    ctx.restore();
}

// ===== RENDER LAYER 2: FROSTED GLASS HUD =====
function renderFrostedGlassHUDFrame() {
    ctx.save();
    ctx.globalAlpha = hudFrameLayer2.opacity;

    const pTL = hudFrameLayer2.topLeft;
    const pBL = hudFrameLayer2.bottomLeft;
    const pTR = hudFrameLayer2.topRight;
    const pBR = hudFrameLayer2.bottomRight;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pTL.x, pTL.y);
    ctx.lineTo(pTR.x, pTR.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pBL.x, pBL.y);
    ctx.closePath();
    ctx.clip();

    ctx.filter = "blur(4px) grayscale(35%) contrast(90%)";
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.filter = "none"; 

    ctx.fillStyle = "rgba(40, 44, 52, 0.22)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.restore(); 

    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 1.0;
    ctx.shadowBlur = 3;
    ctx.shadowColor = "rgba(255, 255, 255, 0.3)";

    ctx.beginPath();
    ctx.moveTo(pTL.x, pTL.y);
    ctx.lineTo(pTR.x, pTR.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pBL.x, pBL.y);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
    ctx.lineWidth = 1.5;
    const cLen = 10; 

    ctx.beginPath();
    ctx.moveTo(pTL.x + cLen, pTL.y); ctx.lineTo(pTL.x, pTL.y); ctx.lineTo(pTL.x, pTL.y + cLen);
    ctx.moveTo(pTR.x - cLen, pTR.y); ctx.lineTo(pTR.x, pTR.y); ctx.lineTo(pTR.x, pTR.y + cLen);
    ctx.moveTo(pBR.x - cLen, pBR.y); ctx.lineTo(pBR.x, pBR.y); ctx.lineTo(pBR.x, pBR.y - cLen);
    ctx.moveTo(pBL.x + cLen, pBL.y); ctx.lineTo(pBL.x, pBL.y); ctx.lineTo(pBL.x, pBL.y - cLen);
    ctx.stroke();

    ctx.restore();
}

// ===== RENDER LAYER 3 (FITUR BARU): PSEUDO THERMAL VISION OVERLAY =====
function renderThermalHUDFrame() {
    ctx.save();
    // Transparansi lembut antara 20% - 35%
    ctx.globalAlpha = hudFrameLayer3.opacity * 0.28;

    const pTL = hudFrameLayer3.topLeft;
    const pBL = hudFrameLayer3.bottomLeft;
    const pTR = hudFrameLayer3.topRight;
    const pBR = hudFrameLayer3.bottomRight;

    // 1. CLIPPING PATH AREA POLYGON LAYER 3
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pTL.x, pTL.y);
    ctx.lineTo(pTR.x, pTR.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pBL.x, pBL.y);
    ctx.closePath();
    ctx.clip();

    // 2. THERMAL LUMINANCE OVERLAY USING CANVAS GRADIENT MAP
    const width = canvas.width;
    const height = canvas.height;

    // Render video ke thermal canvas dengan penyesuaian kontras tinggi untuk pemisahan kecerahan
    if (thermalCanvas.width !== width || thermalCanvas.height !== height) {
        thermalCanvas.width = width;
        thermalCanvas.height = height;
    }

    thermalCtx.filter = "contrast(180%) brightness(110%) blur(2px)";
    thermalCtx.drawImage(video, 0, 0, width, height);

    // Gambarkan hasil thermal buffer ke canvas utama
    ctx.drawImage(thermalCanvas, 0, 0);

    // Dynamic Thermal Spectrum Gradient Map (Blue -> Cyan -> Green -> Yellow -> Orange -> Red)
    const thermalGrad = ctx.createLinearGradient(pTL.x, pTL.y, pBR.x, pBR.y);
    thermalGrad.addColorStop(0.00, "rgba(0, 0, 255, 0.75)");    // Biru
    thermalGrad.addColorStop(0.20, "rgba(0, 255, 255, 0.70)");  // Cyan
    thermalGrad.addColorStop(0.40, "rgba(0, 255, 0, 0.65)");    // Hijau
    thermalGrad.addColorStop(0.65, "rgba(255, 255, 0, 0.75)");  // Kuning
    thermalGrad.addColorStop(0.85, "rgba(255, 128, 0, 0.80)");  // Oranje
    thermalGrad.addColorStop(1.00, "rgba(255, 0, 0, 0.85)");    // Merah

    // Blend thermal colors dengan gambar berdasarkan kecerahan
    ctx.globalCompositeOperation = "color-dodge";
    ctx.fillStyle = thermalGrad;
    ctx.fillRect(0, 0, width, height);

    // Kembalikan ke mode komposisi normal
    ctx.globalCompositeOperation = "source-over";
    ctx.restore(); // Lepas clipping path

    // 3. BORDER DENGAN GLOW PULSE ANIMATION
    const pulse = Math.sin(performance.now() * 0.005) * 0.5 + 0.5; // Efek denyut sinus (0s - 1s)
    const borderGlow = 2 + pulse * 4;

    ctx.save();
    ctx.globalAlpha = hudFrameLayer3.opacity; // Border menggunakan alpha penuh yang di-fade
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 0.8; // Lebih tipis dari Layer 1 & Layer 2
    ctx.shadowBlur = borderGlow;
    ctx.shadowColor = "#ffffff";

    ctx.beginPath();
    ctx.moveTo(pTL.x, pTL.y);
    ctx.lineTo(pTR.x, pTR.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pBL.x, pBL.y);
    ctx.closePath();
    ctx.stroke();

    ctx.restore();
    ctx.restore();
}

// ===== FITUR WATERMARK =====
function renderWatermark() {
    ctx.save();
    const posX = canvas.width - 25;
    const posY = canvas.height - 25;

    ctx.font = "bold 16px 'Courier New', Courier, monospace";
    ctx.textAlign = "right";
    
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 6;
    ctx.fillStyle = "#ffffff";

    ctx.save();
    ctx.translate(posX, posY);
    ctx.scale(-1, 1);
    ctx.fillText("BY: RIZ_PROJECT", 0, 0);
    ctx.restore();

    ctx.restore();
}

// Inisialisasi sistem
initWebcam();
