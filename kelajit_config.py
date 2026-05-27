# ComfyUI_KelaJIT
# Configuration for KelaJit extensions
# License: GPL-3.0

import os

# Get the base directory path (где находится этот файл)
_BASE_PATH: str = os.path.dirname(os.path.realpath(__file__))

# Path to the styles folder
STYLES_PATH: str = os.path.join(_BASE_PATH, "styles")

# Allowed image file extensions (множество для быстрого поиска)
IMAGE_EXTENSIONS: set[str] = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tiff", ".tif"}

# Log prefix for consistent logging
LOG_PREFIX: str = "[KelaJit]"
