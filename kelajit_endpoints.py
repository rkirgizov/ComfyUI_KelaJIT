# ComfyUI_KelaJIT
# Server Endpoints for KelaJit functionality
# License: GPL-3.0

from __future__ import annotations

import os
import sys
import logging
import json
from functools import wraps
from aiohttp import web
from typing import Callable, Any

from .kelajit_config import STYLES_PATH, IMAGE_EXTENSIONS, LOG_PREFIX

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)

# Disable log propagation to prevent duplication
logger.propagate = False

if not logger.handlers:
    handler = logging.StreamHandler(sys.stdout)
    handler.setLevel(logging.INFO)  # Set to INFO to avoid spam during startup
    formatter = logging.Formatter(f'{LOG_PREFIX}: %(message)s')
    handler.setFormatter(formatter)
    logger.addHandler(handler)


def handle_endpoint_errors(func: Callable[..., Any]) -> Callable[..., Any]:
    """Decorator for centralized error handling in endpoints"""
    @wraps(func)
    async def wrapper(*args: Any, **kwargs: Any) -> web.Response:
        try:
            return await func(*args, **kwargs)
        except Exception as e:
            logger.error(f"Error in {func.__name__}: {e}")
            # Try to determine if this is a request
            if args and hasattr(args[0], 'query'):
                return web.json_response({"success": False, "error": str(e)}, status=500)
            return web.Response(status=500, text=f"Internal server error: {str(e)}")
    return wrapper
        

class KelaJitServerEndpoints:
    """Server endpoints for KelaJit image serving"""
    
    def __init__(self) -> None:
        self._register_endpoints()
    
    def _register_endpoints(self) -> None:
        from server import PromptServer  # type: ignore
        import folder_paths  # type: ignore
        
        # NOTE: /kelajit/view endpoint moved to KelaJit_StylesLoader.py for styles
        # and KelaJit_LoraLoader.py for LoRA cache images
        # This file now only contains other KelaJit endpoints
        
        @PromptServer.instance.routes.get("/kelajit/input/list")
        @handle_endpoint_errors
        async def kelajit_input_list(request: web.Request) -> web.Response:
            """List all images in input folder"""
            try:
                input_path = folder_paths.get_input_directory()
                if not os.path.exists(input_path):
                    return web.json_response({"success": True, "files": []})
                
                results = []
                for root, dirs, filenames in os.walk(input_path):
                    for f in filenames:
                        if os.path.splitext(f)[1].lower() not in IMAGE_EXTENSIONS:
                            continue
                        full = os.path.join(root, f)
                        if not os.path.isfile(full):
                            continue
                        rel = os.path.relpath(full, input_path).replace(os.sep, "/")
                        results.append(rel)
                
                files = sorted(results)
                return web.json_response({"success": True, "files": files})
            except Exception as e:
                logger.error(f"Error listing input images: {e}")
                return web.json_response({"success": False, "error": str(e)}, status=500)
        
        @PromptServer.instance.routes.post("/kelajit/upload")
        @handle_endpoint_errors
        async def kelajit_upload(request: web.Request) -> web.Response:
            """Upload images to input folder"""
            try:
                reader = await request.multipart()
                input_dir = folder_paths.get_input_directory()
                saved = []
                errors = []
                
                async for part in reader:
                    if part.name != "images":  # type: ignore
                        await part.read()  # type: ignore
                        continue
                    
                    original_name = part.filename or ""  # type: ignore
                    safe_name = os.path.basename(original_name).strip()
                    if not safe_name or '..' in safe_name or '\x00' in safe_name:
                        errors.append(f"Invalid filename: {original_name}")
                        await part.read()  # type: ignore
                        continue
                    
                    ext = os.path.splitext(safe_name)[1].lower()
                    if ext not in IMAGE_EXTENSIONS:
                        errors.append(f"Unsupported format: {safe_name}")
                        await part.read()  # type: ignore
                        continue
                    
                    data = await part.read(decode=False)  # type: ignore
                    if not data:
                        errors.append(f"Empty file: {safe_name}")
                        continue
                    
                    # Unique filename
                    stem, suffix = os.path.splitext(safe_name)
                    dest = os.path.join(input_dir, safe_name)
                    counter = 1
                    while os.path.exists(dest):
                        dest = os.path.join(input_dir, f"{stem} ({counter}){suffix}")
                        counter += 1
                    
                    final_name = os.path.basename(dest)
                    with open(dest, "wb") as f:
                        f.write(data)
                    
                    saved.append(final_name)
                
                return web.json_response({"success": True, "files": saved, "errors": errors})
            except Exception as e:
                logger.error(f"Error uploading images: {e}")
                return web.json_response({"success": False, "error": str(e), "files": []}, status=500)
        
        @PromptServer.instance.routes.get("/kelajit/styles/subfolders")
        @handle_endpoint_errors
        async def kelajit_subfolders(request: web.Request) -> web.Response:
            """List subfolders in styles folder (first level only)"""
            try:
                if not os.path.exists(STYLES_PATH):
                    return web.json_response({"success": True, "folders": ["all"]})
                
                folders = ["all"]  # Always add "all" first
                for item in os.listdir(STYLES_PATH):
                    item_path = os.path.join(STYLES_PATH, item)
                    if os.path.isdir(item_path):
                        folders.append(item)
                
                folders.sort()
                # Ensure "all" is always first
                if "all" in folders:
                    folders.remove("all")
                    folders.insert(0, "all")
                
                return web.json_response({"success": True, "folders": folders})
            except Exception as e:
                logger.error(f"Error listing subfolders: {e}")
                return web.json_response({"success": False, "error": str(e), "folders": ["all"]}, status=500)
        
        @PromptServer.instance.routes.get("/kelajit/styles/list")
        @handle_endpoint_errors
        async def kelajit_styles_list(request: web.Request) -> web.Response:
            """List images in styles folder, optionally filtered by subfolder"""
            try:
                subfolder = request.query.get("subfolder", "all")
                
                if subfolder == "all":
                    # All files from all subfolders
                    results = []
                    for root, dirs, filenames in os.walk(STYLES_PATH):
                        for f in filenames:
                            if os.path.splitext(f)[1].lower() not in IMAGE_EXTENSIONS:
                                continue
                            full = os.path.join(root, f)
                            if not os.path.isfile(full):
                                continue
                            rel = os.path.relpath(full, STYLES_PATH).replace(os.sep, "/")
                            results.append(rel)
                else:
                    # Only files from the specified subfolder
                    target_path = os.path.join(STYLES_PATH, subfolder)
                    if not os.path.exists(target_path) or not os.path.isdir(target_path):
                        return web.json_response({"success": True, "files": []})
                    
                    results = []
                    for root, dirs, filenames in os.walk(target_path):
                        for f in filenames:
                            if os.path.splitext(f)[1].lower() not in IMAGE_EXTENSIONS:
                                continue
                            full = os.path.join(root, f)
                            if not os.path.isfile(full):
                                continue
                            rel = os.path.relpath(full, STYLES_PATH).replace(os.sep, "/")
                            results.append(rel)
                
                files = sorted(results)
                return web.json_response({"success": True, "files": files})
            except Exception as e:
                logger.error(f"Error listing styles images: {e}")
                return web.json_response({"success": False, "error": str(e), "files": []}, status=500)
        
        @PromptServer.instance.routes.get("/kelajit/styles/prompt")
        @handle_endpoint_errors
        async def kelajit_styles_prompt(request: web.Request) -> web.Response:
            """Get style prompt from styles.json by folder and name"""
            try:
                folder = request.query.get("folder", "")
                name = request.query.get("name", "")
                
                if not folder or not name:
                    return web.json_response({"success": False, "prompt": None})
                
                styles_file = os.path.join(STYLES_PATH, folder, "styles.json")
                if not os.path.exists(styles_file):
                    return web.json_response({"success": True, "prompt": None})
                
                with open(styles_file, "r", encoding="utf-8") as f:
                    styles_data = json.load(f)
                
                # Search by name (without extension)
                for style in styles_data:
                    if style.get("name") == name:
                        prompt = style.get("prompt", "")
                        return web.json_response({"success": True, "prompt": prompt})
                
                return web.json_response({"success": True, "prompt": None})
            except Exception as e:
                logger.error(f"Error fetching style prompt: {e}")
                return web.json_response({"success": False, "error": str(e), "prompt": None}, status=500)
        
        # ==================== LoRA Endpoints ====================
        
        @PromptServer.instance.routes.get("/kelajit/loras/list")
        @handle_endpoint_errors
        async def kelajit_loras_list(request: web.Request) -> web.Response:
            """List all available LoRA files"""
            try:
                import folder_paths  # type: ignore
                loras = folder_paths.get_filename_list("loras")
                return web.json_response({"success": True, "loras": loras})
            except Exception as e:
                logger.error(f"Error listing LoRAs: {e}")
                return web.json_response({"success": False, "error": str(e), "loras": []}, status=500)
        
        @PromptServer.instance.routes.get("/kelajit/loras/info")
        @handle_endpoint_errors
        async def kelajit_loras_info(request: web.Request) -> web.Response:
            """Get LoRA info (trigger words, Civitai URL, etc.)"""
            try:
                import folder_paths  # type: ignore
                lora_name = request.query.get("name", "")
                
                if not lora_name:
                    return web.json_response({"success": False, "info": None})
                
                # Get LoRA file path
                lora_path = folder_paths.get_full_path("loras", lora_name)
                if not lora_path:
                    return web.json_response({"success": False, "info": None})
                
                # Extract info from metadata or file
                info = _get_lora_info(lora_path, lora_name)
                return web.json_response({"success": True, "info": info})
            except Exception as e:
                logger.error(f"Error getting LoRA info: {e}")
                return web.json_response({"success": False, "error": str(e), "info": None}, status=500)

        # ==================== ASSETS ENDPOINTS ====================

        @PromptServer.instance.routes.get("/kelajit/assets/loras/list")
        @handle_endpoint_errors
        async def assets_loras_list(request: web.Request) -> web.Response:
            """List all LoRAs for Assets Browser"""
            try:
                import folder_paths
                loras = folder_paths.get_filename_list("loras")
                return web.json_response({"success": True, "loras": loras})
            except Exception as e:
                logger.error(f"Error listing LoRAs for assets: {e}")
                return web.json_response({"success": False, "error": str(e), "loras": []}, status=500)

        @PromptServer.instance.routes.get("/kelajit/assets/loras/info")
        @handle_endpoint_errors
        async def assets_loras_info(request: web.Request) -> web.Response:
            """Get LoRA info for Assets Browser"""
            try:
                import folder_paths
                lora_name = request.query.get("name", "")
                
                if not lora_name:
                    return web.json_response({"success": False, "info": None})
                
                lora_path = folder_paths.get_full_path("loras", lora_name)
                if not lora_path:
                    return web.json_response({"success": False, "info": None})
                
                info = _get_lora_info(lora_path, lora_name)
                return web.json_response({"success": True, "info": info})
            except Exception as e:
                logger.error(f"Error getting LoRA info for assets: {e}")
                return web.json_response({"success": False, "error": str(e), "info": None}, status=500)



def _get_lora_info(lora_path: str, lora_name: str) -> dict:
    """Extract LoRA information from metadata.
    
    Args:
        lora_path: Full path to LoRA file
        lora_name: LoRA filename
    
    Returns:
        dict: LoRA information (trigger words, Civitai URL, etc.)
    """
    try:
        from safetensors import safe_open  # type: ignore
        
        metadata = {}
        with safe_open(lora_path, framework="pt") as f:  # type: ignore
            metadata = f.metadata() or {}
        
        # Extract trigger words from metadata
        trigger_words = []
        civitai_url = None
        
        if metadata:
            # Source 1: ss_tags
            if "ss_tags" in metadata:
                tags_str = metadata["ss_tags"]
                if tags_str:
                    tags = [tag.strip() for tag in tags_str.split(",") if tag.strip()]
                    trigger_words.extend(tags)
            
            # Source 2: ss_training_comment
            if "ss_training_comment" in metadata:
                comment = metadata["ss_training_comment"]
                words = _parse_trigger_words_from_text(comment)
                trigger_words.extend(words)
            
            # Source 3: ss_comment
            if "ss_comment" in metadata:
                comment = metadata["ss_comment"]
                words = _parse_trigger_words_from_text(comment)
                trigger_words.extend(words)
                
                # Check for Civitai URL
                if "civitai.com" in comment:
                    civitai_url = _extract_civitai_url(comment)
        
            # Remove duplicates and filter
            trigger_words = list(dict.fromkeys(trigger_words))
            trigger_words = [w for w in trigger_words if w and len(w) > 0]
        
        return {
            "name": lora_name,
            "trigger_words": trigger_words[:20],  # Limit to 20 words
            "civitai_url": civitai_url,
            "has_info": len(trigger_words) > 0 or civitai_url is not None
        }
    except Exception as e:
        logger.warning(f"Failed to extract LoRA info: {e}")
        return {
            "name": lora_name,
            "trigger_words": [],
            "civitai_url": None,
            "has_info": False
        }


def _parse_trigger_words_from_text(metadata_text: str) -> list[str]:
    """Extract trigger words from metadata text.
    
    Args:
        metadata_text: Metadata string from LoRA file
    
    Returns:
        list: List of trigger words
    """
    trigger_words = []
    
    try:
        import re
        
        # Pattern 1: "Trigger words: ..."
        match = re.search(r'trigger\s*words?\s*[:=]\s*(.+?)(?:\n|$)', metadata_text, re.IGNORECASE)
        if match:
            words = match.group(1).split(",")
            trigger_words = [w.strip() for w in words if w.strip()]
            return trigger_words
        
        # Pattern 2: "trained words: ..."
        match = re.search(r'trained\s*words?\s*[:=]\s*(.+?)(?:\n|$)', metadata_text, re.IGNORECASE)
        if match:
            words = match.group(1).split(",")
            trigger_words = [w.strip() for w in words if w.strip()]
            return trigger_words
        
        # Pattern 3: "Prompts: ..."
        match = re.search(r'prompts?\s*[:=]\s*(.+?)(?:\n|$)', metadata_text, re.IGNORECASE)
        if match:
            words = match.group(1).split(",")
            trigger_words = [w.strip() for w in words if w.strip()]
            return trigger_words
        
        # Fallback: split by comma
        words = [w.strip() for w in metadata_text.split(",") if w.strip()]
        # Filter short words and numbers
        trigger_words = [w for w in words if len(w) > 1 and not w.isdigit()]
        
    except Exception:
        pass
    
    return trigger_words[:20]


def _extract_civitai_url(metadata_text: str) -> str | None:
    """Extract Civitai URL from metadata text.
    
    Args:
        metadata_text: Metadata string from LoRA file
    
    Returns:
        str or None: Civitai URL if found
    """
    try:
        import re
        
        # Look for Civitai URL pattern
        match = re.search(r'https://civitai\.com/models/\d+', metadata_text)
        if match:
            return match.group(0)
        
        # Also try full URL with version
        match = re.search(r'https://civitai\.com/models/\d+/[a-zA-Z0-9_-]+', metadata_text)
        if match:
            return match.group(0)
    except Exception:
        pass
    
    return None
        
# Initialize endpoints on import
try:
    KelaJitServerEndpoints()
except Exception as e:
    logger.error(f"Failed to initialize: {e}")
