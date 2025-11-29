// app.js - Smart e-Waste Sorter
let model = null;
let labels = []; // will be filled when model loads (Teachable Machine provides labels.json in export)
const canvas = document.getElementById('preview');
const ctx = canvas.getContext('2d');
const video = document.getElementById('webcam');

const upload = document.getElementById('imgUpload');
const cameraBtn = document.getElementById('cameraBtn');
const stopCamBtn = document.getElementById('stopCamBtn');
const loadModelBtn = document.getElementById('loadModelBtn');
const modelSelect = document.getElementById('modelSelect');
const tmUrlInput = document.getElementById('tmUrl');

upload.onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    drawToCanvas(img);
    predictCanvas();
  };
  img.src = URL.createObjectURL(file);
};

// Webcam handling
let stream = null;
cameraBtn.onclick = async () => {
  if (model === null) {
    alert('Load a model first.');
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    video.srcObject = stream;
    video.style.display = 'block';
    stopCamBtn.style.display = 'inline-block';
    cameraBtn.style.display = 'none';
    // start drawing loop
    requestAnimationFrame(webcamLoop);
  } catch (err) {
    console.error(err);
    alert('Could not start webcam: ' + err.message);
  }
};
stopCamBtn.onclick = () => {
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  video.style.display = 'none';
  stopCamBtn.style.display = 'none';
  cameraBtn.style.display = 'inline-block';
};

function webcamLoop() {
  if (!stream) return;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  predictCanvas();
  requestAnimationFrame(webcamLoop);
}

// draw any image to canvas sized correctly
function drawToCanvas(img) {
  // maintain aspect ratio and center-crop into canvas
  const cw = canvas.width, ch = canvas.height;
  const ratio = Math.max(cw / img.width, ch / img.height);
  const w = img.width * ratio, h = img.height * ratio;
  const x = (cw - w) / 2, y = (ch - h) / 2;
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(img, x, y, w, h);
}

// load model from local ./model or TeachableMachine url
async function loadModelFromLocal() {
  try {
    model = await tf.loadLayersModel("./model/model.json");

    // Load labels
    try {
      const resp = await fetch("./model/metadata.json");
      if (resp.ok) {
        const meta = await resp.json();
        labels = meta.labels || [];
      }
    } catch (e) { labels = []; }

    alert("Local Keras model loaded successfully!");
  } catch (err) {
    console.error(err);
    alert("Error loading model: " + err.message);
  }
}



// load from Teachable Machine URL (paste export root URL)
// Example: https://teachablemachine.withgoogle.com/models/ABC123/ -> use model.json at `${url}model.json`
async function loadModelFromTM(urlRoot) {
  try {
    // normalize url (ensure trailing slash)
    if (!urlRoot.endsWith('/')) urlRoot += '/';
    const modelURL = urlRoot + 'model.json';
    model = await tf.loadGraphModel(modelURL);
    // labels: Teachable Machine usually provides metadata.json or labels in model
    try {
      const metaResp = await fetch(urlRoot + 'metadata.json');
      if (metaResp.ok) {
        const meta = await metaResp.json();
        labels = meta.labels || [];
      } else {
        labels = [];
      }
    } catch (e) { labels = []; }
    alert('Teachable Machine model loaded.');
  } catch (err) {
    console.error(err);
    alert('Failed to load TM model: ' + err.message);
  }
}

// top-level load button
loadModelBtn.onclick = async () => {
  const mode = modelSelect.value;
  if (mode === 'local') {
    await loadModelFromLocal();
  } else {
    const url = tmUrlInput.value.trim();
    if (!url) return alert('Paste the Teachable Machine model URL (root folder).');
    await loadModelFromTM(url);
  }
};

// run prediction on current canvas
async function predictCanvas() {
  if (!model) return;

  let imgTensor = tf.browser.fromPixels(canvas).toFloat();
  
  // your model expects 224x224 (verified)
  let resized = tf.image.resizeBilinear(imgTensor, [224, 224]);

  // normalize
  let normalized = resized.div(255).expandDims(0);

  let preds;

  try {
    // Keras model uses model.predict
    let output = model.predict(normalized);
    preds = Array.from(output.dataSync());
  } catch (err) {
    console.error("Prediction failed:", err);
    return;
  }

  // if labels empty → auto generate
  let labelList = labels.length ? labels : preds.map((_, i) => `Class ${i}`);

  const sorted = preds
    .map((p, i) => ({ label: labelList[i], prob: p }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, 3);

  showPredictions(sorted);
}


function showPredictions(arr) {
  const predList = document.getElementById('predList');
  predList.innerHTML = '';
  arr.forEach(p => {
    const el = document.createElement('div');
    el.innerText = `${p.label} — ${(p.prob*100).toFixed(1)}%`;
    predList.appendChild(el);
  });
  // pick top
  const top = arr[0];
  if (!top) return;
  // Map label to bin & tips
  const mapping = getBinMapping(top.label);
  document.getElementById('binResult').innerText = mapping.bin;
  document.getElementById('tips').innerHTML = `<strong>Tips:</strong> ${mapping.tips}`;
}

// mapping function: customize labels to bins & tips
function getBinMapping(label) {
  const L = label.toLowerCase();
  // simple keyword mapping, add your labels here
  if (L.includes('battery')) {
    return { bin: 'Hazardous / E-waste collection', tips: 'Lead-acid and lithium batteries must be recycled at authorised e-waste collection points. Do NOT put in regular bins.' };
  }
  if (L.includes('pcb') || L.includes('circuit') || L.includes('motherboard') || L.includes('electronic')) {
    return { bin: 'E-waste collection (Electronics)', tips: 'Donate working components or take to certified e-waste recyclers. Remove personal data from storage devices.' };
  }
  if (L.includes('charger') || L.includes('cable') || L.includes('adapter')) {
    return { bin: 'E-waste / Mixed electronics', tips: 'Short cables and chargers can be recycled with other small electronics.' };
  }
  if (L.includes('metal')) {
    return { bin: 'Metal recycling', tips: 'Remove non-metal parts. Metals can be sent to metal recycling centres.' };
  }
  if (L.includes('plastic')) {
    return { bin: 'Plastic recycling (non-hazardous)', tips: 'Clean large plastic parts. Small mixed items might go to e-waste recycler.' };
  }
  if (L.includes('glass') || L.includes('screen')) {
    return { bin: 'Glass / Screen recycling', tips: 'Screens contain hazardous materials — recycle through e-waste specialist.' };
  }
  // default
  return { bin: 'E-waste collection', tips: 'Take to authorized e-waste drop-off or municipal e-waste drives.' };
}

// attempt warm-up: try to load default local model automatically (if present)
(async function tryAutoLoadLocal(){
  try {
    // check model.json exists
    const resp = await fetch('./model/model.json', { method:'HEAD' });
    if (resp.ok) {
      await loadModelFromLocal();
    }
  } catch (e){}
})();
