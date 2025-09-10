const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // 从渲染器 -> 主进程 (发送指令给Python)
  sendToPython: (data) => {
    ipcRenderer.send('python-input', data);
  },
  // 从主进程 -> 渲染器 (接收来自Python的消息)
  onPythonMessage: (func) => {
    // 明确地只传递从 main.js 发来的第一个参数 (message object)
    const subscription = (event, message) => func(message);
    ipcRenderer.on('python-message', subscription);
    // 返回一个取消订阅的函数
    return () => {
      ipcRenderer.removeListener('python-message', subscription);
    };
  },
  // 从渲染器 -> 主进程 (需要等待返回，如文件对话框)
  invoke: (channel, data) => {
    return ipcRenderer.invoke(channel, data);
  }
});
