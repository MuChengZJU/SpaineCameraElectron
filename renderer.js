document.addEventListener('DOMContentLoaded', () => {
    // --- DOM Elements ---
    const videoFeed = document.getElementById('video-feed');
    const viewfinderCanvas = document.getElementById('viewfinder-canvas');
    const groupIdInput = document.getElementById('group-id');
    const promptEl = document.getElementById('prompt');
    const captureBtn = document.getElementById('capture-btn');
    const retakeBtn = document.getElementById('retake-btn');
    const thumbnailsContainer = document.getElementById('thumbnails-container');
    const setDirBtn = document.getElementById('set-dir-btn');
    const saveDirDisplay = document.getElementById('save-dir-display');
    const rotateLeftBtn = document.getElementById('rotate-left-btn');
    const rotateRightBtn = document.getElementById('rotate-right-btn');
    const statusBar = document.getElementById('status-bar');

    // --- App State ---
    const STEPS = [
        { key: "front", prompt: "请拍摄-正面站立", viewfinder: "standing" },
        { key: "back", prompt: "请拍摄-背面站立", viewfinder: "standing" },
        { key: "left", prompt: "请拍摄-左侧面站立", viewfinder: "standing" },
        { key: "right", prompt: "请拍摄-右侧面站立", viewfinder: "standing" },
        { key: "bend", prompt: "请拍摄-前屈背部", viewfinder: "bend" },
    ];
    let appState = {
        currentStepIndex: 0,
        groupId: '',
        saveDir: '',
        captures: {}, // { front: 'path/to/img.jpg', ... }
    };

    // --- Canvas & Viewfinder ---
    const ctx = viewfinderCanvas.getContext('2d');
    let lastKnownFrameSize = { w: 0, h: 0, x: 0, y: 0 };

    function drawViewfinder() {
        if (!videoFeed.src || lastKnownFrameSize.w === 0) return;

        const { w, h, x, y } = lastKnownFrameSize;
        viewfinderCanvas.width = w;
        viewfinderCanvas.height = h;
        viewfinderCanvas.style.top = `${y}px`;
        viewfinderCanvas.style.left = `${x}px`;
        
        ctx.clearRect(0, 0, w, h);

        const mode = STEPS[appState.currentStepIndex].viewfinder;
        let rect;

        if (mode === 'standing') {
            const marginW = w * 0.1;
            const marginH = h * 0.1;
            rect = { x: marginW, y: marginH, w: w - 2 * marginW, h: h - 2 * marginH };
        } else { // bend
            const marginW = w * 0.1;
            rect = { x: marginW, y: h * 0.5, w: w - 2 * marginW, h: h * 0.4 };
        }

        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 8);
        ctx.fill('evenodd');

        ctx.strokeStyle = 'rgba(52, 152, 219, 0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 8);
        ctx.stroke();
    }
    
    // --- Update UI ---
    function updateUI() {
        const canStart = appState.groupId && appState.saveDir;
        captureBtn.disabled = !canStart;
        retakeBtn.disabled = !canStart || !appState.captures[STEPS[appState.currentStepIndex].key];
        
        if (!canStart) {
            promptEl.textContent = '请先设置数据组号和保存目录';
        } else {
            promptEl.textContent = STEPS[appState.currentStepIndex].prompt;
        }

        saveDirDisplay.textContent = appState.saveDir ? `当前目录: ${appState.saveDir}` : '尚未设置';
        
        // Update thumbnails
        thumbnailsContainer.innerHTML = '';
        STEPS.forEach((step, index) => {
            const thumbItem = document.createElement('div');
            thumbItem.className = 'thumb-item';
            if (index === appState.currentStepIndex) {
                thumbItem.classList.add('active');
            }
            const img = document.createElement('img');
            img.src = appState.captures[step.key] ? `file://${appState.captures[step.key]}` : '';
            const label = document.createElement('span');
            label.textContent = step.prompt;
            thumbItem.appendChild(img);
            thumbItem.appendChild(label);
            thumbnailsContainer.appendChild(thumbItem);
        });
        
        drawViewfinder();
    }

    // --- IPC Communication (UPDATED) ---
    function sendToPython(action, data = {}) {
        window.electronAPI.sendToPython({ action, data });
    }

    window.electronAPI.onPythonMessage((command) => {
        // Add a top-level try-catch here to isolate errors
        try {
            handlePythonCommand(command);
        } catch (e) {
            console.error("Error handling python command:", e);
            updateStatus(`前端处理错误: ${e.message}`, 10000);
        }
    });

    function handlePythonCommand(command) {
        if (!command || !command.type) {
            console.warn("Received invalid command from Python:", command);
            return;
        }

        if (command.type === 'video_frame') {
            videoFeed.src = `data:image/jpeg;base64,${command.data}`;
        } else if (command.type === 'capture_response') {
            if (command.data.success) {
                const stepKey = STEPS[appState.currentStepIndex].key;
                appState.captures[stepKey] = command.data.path;
                
                if (appState.currentStepIndex < STEPS.length - 1) {
                    appState.currentStepIndex++;
                } else {
                    updateStatus('全部拍摄完成!', 5000);
                }
                updateUI();
            } else {
                updateStatus(`拍照失败: ${command.data.error}`, 5000);
            }
        } else if (command.type === 'info') {
            updateStatus(command.data, 3000);
        } else if (command.type === 'error' || command.type === 'fatal') {
            updateStatus(`后端错误: ${command.data}`, 10000);
        }
    }

    // --- Event Listeners ---
    groupIdInput.addEventListener('input', (e) => {
        appState.groupId = e.target.value.trim();
        updateUI();
    });

    setDirBtn.addEventListener('click', async () => {
        const path = await window.electronAPI.invoke('dialog:openDirectory');
        if (path) {
            appState.saveDir = path;
            updateUI();
        }
    });

    captureBtn.addEventListener('click', () => {
        const step = STEPS[appState.currentStepIndex];
        const filename = `${appState.groupId}-${appState.currentStepIndex + 1}-${step.key}.jpg`;
        sendToPython('capture', { saveDir: appState.saveDir, filename });
        updateStatus('拍照...');
    });

    retakeBtn.addEventListener('click', () => {
         const step = STEPS[appState.currentStepIndex];
        const filename = `${appState.groupId}-${appState.currentStepIndex + 1}-${step.key}.jpg`;
        sendToPython('capture', { saveDir: appState.saveDir, filename });
        updateStatus('重拍...');
    });
    
    rotateLeftBtn.addEventListener('click', () => sendToPython('rotate_left'));
    rotateRightBtn.addEventListener('click', () => sendToPython('rotate_right'));

    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !captureBtn.disabled) {
            e.preventDefault();
            captureBtn.click();
        }
        // 快捷键：数字键0-5切换相机索引
        if (/^Digit[0-5]$/.test(e.code)) {
            const idx = parseInt(e.code.replace('Digit',''), 10);
            sendToPython('set_device', { index: idx });
            updateStatus(`切换相机为索引 ${idx}`);
        }
    });
    
    videoFeed.onload = () => {
        // Recalculate displayed image size and position for canvas overlay
        const imgAspectRatio = videoFeed.naturalWidth / videoFeed.naturalHeight;
        const container = videoFeed.parentElement;
        const containerAspectRatio = container.clientWidth / container.clientHeight;
        
        let w, h, x, y;
        if (imgAspectRatio > containerAspectRatio) { // Limited by width
            w = container.clientWidth;
            h = w / imgAspectRatio;
        } else { // Limited by height
            h = container.clientHeight;
            w = h * imgAspectRatio;
        }
        
        x = (container.clientWidth - w) / 2;
        y = (container.clientHeight - h) / 2;
        
        lastKnownFrameSize = { w, h, x, y };
        drawViewfinder();
    };

    window.addEventListener('resize', () => {
        // Force a recalculation on next frame load
        if (videoFeed.src) videoFeed.dispatchEvent(new Event('load'));
    });

    // --- Utility ---
    function updateStatus(message, timeout = 3000) {
        statusBar.textContent = message;
        if (timeout > 0) {
            setTimeout(() => {
                statusBar.textContent = '准备就绪';
            }, timeout);
        }
    }

    // --- Initial Load ---
    updateUI();
});
