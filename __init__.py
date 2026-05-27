from __future__ import annotations

import sys
import logging
from typing import Dict, Any

logger = logging.getLogger("KelaJit")
logger.setLevel(logging.INFO)

# Add handler with prefix
if not logger.handlers:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter('[KelaJit]: %(message)s'))
    logger.addHandler(handler)
    logger.propagate = False

# Initialize KelaJit server endpoints
try:
    from .kelajit_endpoints import KelaJitServerEndpoints
except Exception as e:
    logger.error(f"Failed to import kelajit_endpoints: {e}")

# Import KelaJit LoRA Loader (единственная нода в проекте)
try:
    from .KelaJit_LoraLoader import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
except Exception as e:
    logger.error(f"Failed to import KelaJit_LoraLoader: {e}")
    NODE_CLASS_MAPPINGS: Dict[str, Any] = {}
    NODE_DISPLAY_NAME_MAPPINGS: Dict[str, str] = {}

logger.info("initialized successfully")

WEB_DIRECTORY: str = "./web"

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
]