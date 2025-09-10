const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

// Electron窗口
let mainWindow;
let pythonProc = null;

// --- Communication Buffer for Python ---
class MessageParser {
  constructor(onMessage) {
    this.buffer = Buffer.alloc(0);
    this.onMessage = onMessage;
  }

  addData(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    this.processBuffer();
  }

  processBuffer() {
    while (this.buffer.length >= 4) {
      const contentLength = this.buffer.readUInt32BE(0);
      if (this.buffer.length >= 4 + contentLength) {
        const messageBytes = this.buffer.slice(4, 4 + contentLength);
        const message = JSON.parse(messageBytes.toString('utf-8'));
        this.onMessage(message);
        this.buffer = this.buffer.slice(4 + contentLength);
      } else {
        break; // Not enough data for a full message yet
      }
    }
  }
}

function resolvePythonExecutable() {
  const projectRoot = __dirname;
  // For production, the backend exe will be in the resources folder
  const backendExe = path.join(process.resourcesPath, 'backend_dist', 'camera_backend.exe');

  if (process.env.NODE_ENV !== 'development') {
    return backendExe;
  }
  
  // In development, we still use the venv python
  const venvPython = os.platform() === 'win32'
    ? path.join(projectRoot, '.venv', 'Scripts', 'python.exe')
    : path.join(projectRoot, '.venv', 'bin', 'python');
  return venvPython;
}

// --- IPC Handlers ---
// 允许渲染器进程请求一个用于保存文件的目录
ipcMain.handle('dialog:openDirectory', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: '选择照片保存目录'
  });
  return canceled ? null : filePaths[0];
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile('index.html');
  // mainWindow.webContents.openDevTools(); // 调试时自动打开开发者工具

  const backendScriptPath = path.join(__dirname, 'backend', 'camera_backend.py');
  const executable = resolvePythonExecutable();
  const args = process.env.NODE_ENV !== 'development' ? [] : ['-u', backendScriptPath];

  try {
    pythonProc = spawn(executable, args, {
      cwd: path.dirname(executable),
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  } catch (e) {
    if (process.env.NODE_ENV === 'development') {
      pythonProc = spawn(os.platform() === 'win32' ? 'python' : 'python3', args, {
        cwd: path.dirname(backendScriptPath),
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } else {
        // In production, if the bundled exe fails, there's not much we can do.
        dialog.showErrorBox('Fatal Error', 'Failed to start camera backend.');
        app.quit();
        return;
    }
  }

  const parser = new MessageParser((message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('python-message', message);
    }
  });

  // 将Python脚本的输出转发到渲染器
  pythonProc.stdout.on('data', (data) => {
    parser.addData(data);
  });
  pythonProc.stderr.on('data', (data) => {
    const text = data.toString();
    console.error(`[Python STDERR]: ${text.trim()}`); // 在终端打印错误
  });
  pythonProc.on('exit', (code, signal) => {
    const errorMsg = `Python backend exited: code=${code}, signal=${signal}`;
    console.error(`[Python EXIT]: ${errorMsg}`); // 在终端打印退出信息
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('python-message', { type: 'fatal', data: errorMsg });
    }
  });

  ipcMain.on('python-input', (event, data) => {
    if (pythonProc && pythonProc.stdin.writable) {
        const message = Buffer.from(JSON.stringify(data), 'utf-8');
        const header = Buffer.alloc(4);
        header.writeUInt32BE(message.length, 0);
        pythonProc.stdin.write(header);
        pythonProc.stdin.write(message);
    }
  });

  mainWindow.on('closed', () => {
    if (pythonProc) {
      try { pythonProc.kill(); } catch (e) {}
      pythonProc = null;
    }
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
