import sys
import json
import base64
import time
import os
import platform
import threading
import traceback
import struct

import cv2
import numpy as np


class CameraBackend:
    def __init__(self):
        self.cap = None
        self.running = True
        self.lock = threading.Lock()
        self.last_frame = None
        self.frame_read_failures = 0

        # --- Transform state ---
        self.rotate_quadrants = 1  # 90 deg clockwise
        self.flip_horizontal = False
        self.flip_vertical = False

        # --- Viewfinder state ---
        self.viewfinder_mode = "standing"

    @staticmethod
    def send_message(msg_type, data):
        """Sends a JSON message to stdout with a length-prefix header."""
        message = json.dumps({"type": msg_type, "data": data}).encode('utf-8')
        # Prepend the message with its length, packed as a 4-byte unsigned integer.
        header = struct.pack('!I', len(message))
        sys.stdout.buffer.write(header)
        sys.stdout.buffer.write(message)
        sys.stdout.buffer.flush()

    def get_api_preference(self):
        """Selects the best camera API based on the OS."""
        if platform.system() == "Windows":
            return cv2.CAP_DSHOW
        if platform.system() == "Darwin":
            return cv2.CAP_AVFOUNDATION
        return cv2.CAP_ANY

    def open_camera(self, device_index=0):
        """Opens a camera device."""
        with self.lock:
            if self.cap:
                self.cap.release()
            
            api_preference = self.get_api_preference()
            self.cap = cv2.VideoCapture(device_index, api_preference)

            if not self.cap or not self.cap.isOpened():
                self.cap = None
                return False

            self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1920)
            self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 1080)
            self.send_message("info", f"摄像头已连接 (索引 {device_index})")
            self.frame_read_failures = 0
            return True

    def try_open_any(self):
        for idx in range(0, 6):
            if self.open_camera(idx):
                return True
        return False

    def camera_guardian_thread(self):
        """A daemon thread that monitors and tries to reconnect to the camera."""
        while self.running:
            camera_ok = False
            with self.lock:
                if self.cap and self.cap.isOpened():
                    camera_ok = True

            if not camera_ok:
                self.send_message("info", "未检测到摄像头，正在扫描...")
                if not self.try_open_any():
                    self.send_message("error", "扫描结束，未找到可用摄像头。请检查连接或系统权限。")
            
            time.sleep(3) # Check every 3 seconds

    def apply_transforms(self, frame):
        """Applies rotation and flips to a frame."""
        if self.rotate_quadrants == 1:
            frame = cv2.rotate(frame, cv2.ROTATE_90_CLOCKWISE)
        elif self.rotate_quadrants == 2:
            frame = cv2.rotate(frame, cv2.ROTATE_180)
        elif self.rotate_quadrants == 3:
            frame = cv2.rotate(frame, cv2.ROTATE_90_COUNTERCLOCKWISE)

        if self.flip_horizontal and self.flip_vertical:
            frame = cv2.flip(frame, -1)
        elif self.flip_horizontal:
            frame = cv2.flip(frame, 1)
        elif self.flip_vertical:
            frame = cv2.flip(frame, 0)
        return frame
    
    def run_capture_loop(self):
        """Main loop for capturing and sending video frames."""
        while self.running:
            with self.lock:
                if not self.cap:
                    time.sleep(0.1)
                    continue
                
                ret, frame = self.cap.read()
            
            if not ret:
                self.frame_read_failures += 1
                if self.frame_read_failures > 10: # After 10 consecutive failures
                    with self.lock:
                        if self.cap:
                            self.cap.release()
                        self.cap = None
                    self.send_message("error", "摄像头断开，将尝试自动重连...")
                    self.frame_read_failures = 0
                time.sleep(0.1)
                continue
            
            self.frame_read_failures = 0
            self.last_frame = frame.copy()
            
            processed_frame = self.apply_transforms(frame)

            _, buffer = cv2.imencode('.jpg', processed_frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
            jpg_as_text = base64.b64encode(buffer).decode('utf-8')
            self.send_message("video_frame", jpg_as_text)
            
            time.sleep(1/30)

    def run_command_loop(self):
        """Main loop for reading length-prefixed commands from stdin."""
        while self.running:
            try:
                # Read header to get content length
                header_bytes = sys.stdin.buffer.read(4)
                if len(header_bytes) < 4:
                    break # EOF
                content_length = struct.unpack('!I', header_bytes)[0]
                
                # Read the full message content
                content_bytes = sys.stdin.buffer.read(content_length)
                if len(content_bytes) < content_length:
                    break # EOF
                
                command = json.loads(content_bytes.decode('utf-8'))
                self.handle_command(command)
            except (IOError, struct.error):
                # This can happen if the pipe is closed
                break
            except Exception:
                self.send_message("error", f"Command loop error: {traceback.format_exc()}")
                
    def handle_command(self, command):
        """Processes a command received from the frontend."""
        action = command.get("action")
        data = command.get("data", {})

        if action == "capture":
            self.capture_photo(data)
        elif action == "rotate_left":
            self.rotate_quadrants = (self.rotate_quadrants - 1) % 4
        elif action == "rotate_right":
            self.rotate_quadrants = (self.rotate_quadrants + 1) % 4
        elif action == "set_device":
            idx = int(data.get("index", 0))
            self.open_camera(idx)
        elif action == "stop":
            self.running = False

    def capture_photo(self, data):
        """Saves the last captured frame to a file."""
        if self.last_frame is None:
            self.send_message("capture_response", {"success": False, "error": "No frame available."})
            return

        save_dir = data.get("saveDir")
        filename = data.get("filename")
        if not save_dir or not filename:
            self.send_message("capture_response", {"success": False, "error": "Missing saveDir or filename."})
            return

        os.makedirs(save_dir, exist_ok=True)
        full_path = os.path.join(save_dir, filename)

        transformed_frame = self.apply_transforms(self.last_frame)
        
        try:
            success = cv2.imwrite(full_path, transformed_frame)
            if success:
                self.send_message("capture_response", {"success": True, "path": full_path})
            else:
                self.send_message("capture_response", {"success": False, "error": f"Failed to write image to {full_path}"})
        except Exception as e:
            self.send_message("capture_response", {"success": False, "error": str(e)})

    def start(self):
        """Starts the backend loops in separate threads."""
        guardian = threading.Thread(target=self.camera_guardian_thread)
        guardian.daemon = True
        guardian.start()
        
        capture_thread = threading.Thread(target=self.run_capture_loop)
        capture_thread.daemon = True
        capture_thread.start()
        
        self.run_command_loop()

        with self.lock:
            if self.cap:
                self.cap.release()


if __name__ == "__main__":
    try:
        backend = CameraBackend()
        backend.start()
    except Exception:
        # Note: We must be careful here. If stdout is not a tty, we can't just print.
        # However, for fatal startup errors, this is our best bet.
        CameraBackend.send_message("fatal", traceback.format_exc())
        sys.exit(1)
