# ComfyUI_KelaJit
# KelaJit LoRA Loader Node
# License: GPL-3.0

from __future__ import annotations

import os
import sys
import torch
import folder_paths  # type: ignore
from typing import List, Dict, Any, Optional, Tuple

from .kelajit_config import LOG_PREFIX

import logging

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)
logger.propagate = False

if not logger.handlers:
    handler = logging.StreamHandler(sys.stdout)
    handler.setLevel(logging.INFO)
    formatter = logging.Formatter(f'{LOG_PREFIX}: %(message)s')
    handler.setFormatter(formatter)
    logger.addHandler(handler)


# Глобальный кэш для хранения значений от JS (как в StylesLoader)
_kelajit_lora_cache: Dict[str, Dict[str, Any]] = {}


def _get_lora_files() -> List[str]:
    """Получает список файлов LoRA из папок loras."""
    try:
        lora_paths = folder_paths.get_folder_paths("loras")
        all_loras: List[str] = []
        
        for lora_dir in lora_paths:
            if os.path.exists(lora_dir):
                for filename in os.listdir(lora_dir):
                    if filename.endswith((".safetensors", ".pt", ".ckpt", ".bin")):
                        all_loras.append(filename)
        
        all_loras.sort()
        return all_loras
    except Exception as e:
        logger.warning(f"Failed to get LoRA files: {e}")
        return []


class KelaJitLoraExtractor:
    """Конфигуратор LoRA с JS-интерфейсом (идентичен KelaJitLoraLoader).
    
    Используется для настройки параметров LoRA через JS и передачи их в KelaJitLoraLoaderSimple.
    Интерфейс идентичен KelaJitLoraLoader, но без входов model/clip.
    Поддерживает несколько LoRA одновременно.
    
    Входы:
        Нет (нет model/clip, работает только с JS)
    
    Выходы:
        lora_config_array - JSON строка с массивом LoRA (STRING)
    """
    
    CATEGORY = "KelaJIT"
    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("lora_config_array",)
    FUNCTION = "execute"
    OUTPUT_NODE = True  # Это output node, не требует model/clip входов
    
    # Class variables для хранения списка LoRA (от JS)
    last_loras: List[Dict[str, Any]] = []  # Список словарей: {lora_name, strength, enabled, triggers}
    
    # Скрываем все виджеты из Python (JS интерфейс)
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {},
        }
    
    def execute(self):
        """Выдаёт JSON строку с массивом LoRA из class variables (от JS)."""
        
        import json
        
        # Получаем список LoRA из class variables
        loras_list = KelaJitLoraExtractor.last_loras
        
        logger.info(f"[EXTRACTOR] Execute called, Total LoRAs: {len(loras_list)}")
        logger.info(f"[EXTRACTOR] LoRAs content: {loras_list}")
        
        # Формируем JSON массив
        lora_config_array = {
            "loras": loras_list
        }
        
        json_str_array = json.dumps(lora_config_array, ensure_ascii=False)
        logger.info(f"[EXTRACTOR] Returning: {json_str_array[:200]}...")
        
        return (json_str_array,)


class KelaJitLoraLoaderSimple:
    """Простой LoRA Loader с обычными виджетами Python.
    
    Поддерживает массив LoRA: {"loras": [{"lora_name": "...", "lora_strength": 1.0, ...}, ...]}
    
    Входы:
        model - Входная модель (MODEL)
        clip - Входной CLIP (CLIP)
        lora_config_array - JSON с массивом LoRA (STRING)
    
    Выходы:
        model - Модель с применёнными LoRA (MODEL)
        clip - CLIP с применёнными LoRA (CLIP)
        lora_triggers - Триггерные слова (STRING)
    """
    
    CATEGORY = "KelaJIT"
    RETURN_TYPES = ("MODEL", "CLIP", "STRING")
    RETURN_NAMES = ("model", "clip", "lora_triggers")
    FUNCTION = "execute"
    OUTPUT_NODE = False
    
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "clip": ("CLIP",),
                "lora_config_array": ("STRING", {"default": '{"loras": []}', "multiline": True, "tooltip": "JSON с массивом LoRA от KelaJitLoraExtractor"}),
            },
        }
    
    def execute(
        self,
        model,
        clip,
        lora_config_array: str,
    ):
        """Выполняет загрузку и применение LoRA из JSON конфигурации."""
        
        import json
        
        # Парсим JSON
        try:
            config = json.loads(lora_config_array)
        except json.JSONDecodeError as e:
            logger.error(f"Invalid JSON in lora_config_array: {e}")
            return (model, clip, "")
        
        # Получаем список LoRA
        loras_list = config.get("loras", [])
        
        if not loras_list:
            logger.info("[LOADER] No LoRAs in config")
            return (model, clip, "")
        
        logger.info(f"[LOADER] Processing {len(loras_list)} LoRAs")
        
        # Собираем все триггерные слова
        all_triggers = []
        
        # Применяем каждую LoRA
        for i, lora in enumerate(loras_list):
            lora_name = lora.get("lora_name", "None")
            lora_strength = lora.get("lora_strength", 1.0)
            lora_enable = lora.get("lora_enable", True)
            lora_triggers = lora.get("lora_triggers", "")
            
            # Пропускаем, если LoRA выключена или не выбрана
            if not lora_enable:
                logger.info(f"[LOADER] LoRA #{i+1} is disabled: {lora_name}")
                continue
            
            if lora_name == "None" or not lora_name:
                logger.info(f"[LOADER] LoRA #{i+1} not selected")
                continue
            
            logger.info(f"[LOADER] Applying LoRA #{i+1}: {lora_name} at strength {lora_strength}")
            
            # Загружаем и применяем LoRA
            model, clip, _ = _load_and_apply_lora(
                model, clip, lora_name, lora_strength, 1.0
            )
            
            # Используем только триггеры из JSON (Useful Words из JS)
            if lora_triggers and lora_triggers.strip():
                all_triggers.append(lora_triggers.strip())
                logger.info(f"[LOADER] LoRA #{i+1} triggers: {lora_triggers}")
            else:
                logger.info(f"[LOADER] LoRA #{i+1} has no triggers")
        
        # Формируем итоговые триггерные слова
        if all_triggers:
            text_output = ", ".join(all_triggers)
            logger.info(f"[LOADER] Final triggers: {text_output}")
        else:
            text_output = ""
            logger.info(f"[LOADER] No triggers collected")
        
        return (model, clip, text_output)


class KelaJitLoraLoader:
    """LoRA Loader с кастомным UI (без виджетов Python).
    
    Входы:
        model - Входная модель (MODEL)
        clip - Входной CLIP (CLIP)
    
    Выходы:
        model - Модель с применённой LoRA (MODEL)
        clip - CLIP с применённой LoRA (CLIP)
        text - Триггерные слова выбранной LoRA (STRING)
        lora_info - Информация о LoRA для сохранения в metadata (STRING)
    """
    
    CATEGORY = "KelaJIT"
    RETURN_TYPES = ("MODEL", "CLIP", "STRING", "STRING")
    RETURN_NAMES = ("model", "clip", "text", "lora_info")
    FUNCTION = "execute"
    OUTPUT_NODE = False
    
    # Class variables для хранения последних значений (как в StylesLoader)
    last_lora_name: str = "None"
    last_strength_model: float = 1.0
    last_enabled: bool = True
    last_trigger_words: List[str] = []  # Триггерные слова из JS
    
    # Скрываем все виджеты из Python
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "clip": ("CLIP",),
            },
        }
    
    def execute(
        self,
        model,
        clip,
    ):
        """Выполняет загрузку и применение LoRA."""
        
        # Получаем значения из class variables (от JS)
        enabled = KelaJitLoraLoader.last_enabled
        lora_name = KelaJitLoraLoader.last_lora_name
        strength_model = KelaJitLoraLoader.last_strength_model
        trigger_words = KelaJitLoraLoader.last_trigger_words
        
        # Формируем lora_info для сохранения в metadata
        # Формат: "(lora)name:strength"
        lora_info = f"(lora){lora_name}:{strength_model}" if lora_name != "None" else ""
        
        # Статус
        if not enabled:
            logger.info("LoRA is disabled")
            return (model, clip, "", lora_info)
        
        if lora_name == "None" or not lora_name:
            logger.info("No LoRA selected")
            return (model, clip, "", lora_info)
        
        logger.info(f"Processing LoRA: {lora_name} at strength {strength_model}")
        
        # Загружаем и применяем LoRA
        model, clip, lora_trigger_words = _load_and_apply_lora(
            model, clip, lora_name, strength_model, 1.0
        )
        
        # Формируем текстовый вывод: используем trigger_words из JS или из метаданных
        if trigger_words:
            text_output = ", ".join(trigger_words)
            logger.info(f"Using trigger words from JS: {text_output}")
        elif lora_trigger_words:
            text_output = ", ".join(lora_trigger_words)
            logger.info(f"Using trigger words from metadata: {text_output}")
        else:
            text_output = ""
        
        return (model, clip, text_output, lora_info)


def _load_and_apply_lora(
    model,
    clip,
    lora_name: str,
    strength_model: float,
    strength_clip: float
) -> tuple:
    """Загружает и применяет LoRA к модели и CLIP.
    
    Args:
        model: Входная модель
        clip: Входной CLIP
        lora_name: Имя файла LoRA
        strength_model: Сила для модели
        strength_clip: Сила для CLIP
    
    Returns:
        tuple: (model, clip, trigger_words)
    """
    logger.info(f"[LORA_PATH] Trying to find: {lora_name}")
    
    # Получаем полный путь к файлу LoRA
    try:
        lora_path = folder_paths.get_full_path("loras", lora_name)
        logger.info(f"[LORA_PATH] get_full_path result: {lora_path}")
    except Exception as e:
        logger.error(f"[LORA_PATH] Failed to get LoRA path for {lora_name}: {e}")
        return (model, clip, [])
    
    if not lora_path:
        logger.error(f"[LORA_PATH] lora_path is None for {lora_name}")
        # Пробуем найти напрямую
        loras_dir = folder_paths.get_folder_paths("loras")
        logger.info(f"[LORA_PATH] loras_dir: {loras_dir}")
        if loras_dir:
            for lora_dir in loras_dir:
                potential_path = os.path.join(lora_dir, lora_name)
                logger.info(f"[LORA_PATH] Checking: {potential_path}, exists: {os.path.isfile(potential_path)}")
                if os.path.isfile(potential_path):
                    lora_path = potential_path
                    break
        
        if not lora_path:
            logger.error(f"[LORA_PATH] LoRA NOT FOUND after search: {lora_name}")
            return (model, clip, [])
    
    if not os.path.isfile(lora_path):
        logger.error(f"[LORA_PATH] File not found: {lora_path}")
        return (model, clip, [])
    
    # Логирование применения LoRA
    logger.info(f"[LORA_APPLY] Applying LoRA: {lora_name} (strength: {strength_model})")
    logger.info(f"[LORA_APPLY] Full path: {lora_path}")
    
    # Получаем триггерные слова
    trigger_words = _get_lora_trigger_words(lora_name)
    
    # Применяем LoRA используя стандартный LoraLoader
    try:
        from nodes import LoraLoader  # type: ignore
        lora_loader = LoraLoader()
        # ВАЖНО: load_lora() принимает ИМЯ файла, а не полный путь!
        # get_full_path() нужен только для проверки существования файла
        model, clip = lora_loader.load_lora(
            model, clip, lora_name, strength_model, strength_clip
        )
        logger.info(f"✓ LoRA applied successfully: {lora_name}")
    except Exception as e:
        logger.error(f"Failed to apply LoRA {lora_name}: {e}")
    
    return (model, clip, trigger_words)


def _get_lora_trigger_words(lora_name: str) -> List[str]:
    """Получает триггерные слова из метаданных LoRA.
    
    Args:
        lora_name: Имя файла LoRA
    
    Returns:
        list: Список триггерных слов
    """
    try:
        # Получаем путь к файлу
        lora_path = folder_paths.get_full_path("loras", lora_name)
        if not lora_path:
            logger.warning(f"LoRA path not found for: {lora_name}")
            return []
        
        # Читаем metadata из safetensors файла
        from safetensors import safe_open  # type: ignore
        
        metadata = {}
        with safe_open(lora_path, framework="pt") as f:  # type: ignore
            metadata = f.metadata() or {}
        
        # Логирование для отладки
        logger.info(f"[TRIGGER] LoRA {lora_name} metadata keys: {list(metadata.keys())}")
        
        # Извлекаем триггерные слова из разных источников
        trigger_words = []
        
        # Источник 1: ss_tags (стандартный метаданные LoRA)
        if "ss_tags" in metadata:
            tags_str = metadata["ss_tags"]
            if tags_str:
                logger.info(f"[TRIGGER] Found ss_tags: {tags_str[:200]}...")
                # Разделяем по запятой
                tags = [tag.strip() for tag in tags_str.split(",") if tag.strip()]
                trigger_words.extend(tags)
        else:
            logger.warning(f"[TRIGGER] No ss_tags in metadata")
        
        # Источник 2: ss_training_comment (комментарий к обучению)
        if "ss_training_comment" in metadata:
            comment = metadata["ss_training_comment"]
            if comment:
                logger.info(f"[TRIGGER] Found ss_training_comment: {comment[:200]}...")
                words = _parse_trigger_words_from_text(comment)
                trigger_words.extend(words)
        else:
            logger.warning(f"[TRIGGER] No ss_training_comment in metadata")
        
        # Источник 3: ss_comment (общий комментарий)
        if "ss_comment" in metadata:
            comment = metadata["ss_comment"]
            if comment:
                logger.info(f"[TRIGGER] Found ss_comment: {comment[:200]}...")
                words = _parse_trigger_words_from_text(comment)
                trigger_words.extend(words)
        else:
            logger.warning(f"[TRIGGER] No ss_comment in metadata")
        
        # Источник 4: training_info (альтернативный источник)
        if "training_info" in metadata:
            training_info = metadata["training_info"]
            if training_info:
                logger.info(f"[TRIGGER] Found training_info: {training_info[:500]}...")
                words = _parse_trigger_words_from_text(training_info)
                trigger_words.extend(words)
        else:
            logger.warning(f"[TRIGGER] No training_info in metadata")
        
        # Источник 5: name (иногда содержит описание)
        if "name" in metadata:
            name = metadata["name"]
            if name:
                logger.info(f"[TRIGGER] Found name: {name}")
        
        # Убираем дубликаты и пустые строки
        trigger_words = list(dict.fromkeys(trigger_words))
        trigger_words = [w for w in trigger_words if w and len(w) > 0]
        
        logger.info(f"[TRIGGER] Extracted {len(trigger_words)} trigger words: {trigger_words[:10]}")
        
        return trigger_words
        
    except Exception as e:
        logger.warning(f"Failed to extract trigger words from {lora_name}: {e}")
        import traceback
        logger.warning(traceback.format_exc())
        return []


def _parse_trigger_words_from_text(text: str) -> List[str]:
    """Извлекает триггерные слова из текстового комментария.
    
    Args:
        text: Текст комментария из metadata
    
    Returns:
        list: Список триггерных слов
    """
    trigger_words = []
    
    try:
        import re
        
        # Паттерн 1: "Trigger words: word1, word2, word3"
        match = re.search(r'trigger\s*words?\s*[:=]\s*(.+?)(?:\n|$)', text, re.IGNORECASE)
        if match:
            words = [w.strip() for w in match.group(1).split(",") if w.strip()]
            trigger_words.extend(words)
        
        # Паттерн 2: "trained words: word1, word2"
        match = re.search(r'trained\s*words?\s*[:=]\s*(.+?)(?:\n|$)', text, re.IGNORECASE)
        if match:
            words = [w.strip() for w in match.group(1).split(",") if w.strip()]
            trigger_words.extend(words)
        
        # Паттерн 3: "Prompts: word1, word2"
        match = re.search(r'prompts?\s*[:=]\s*(.+?)(?:\n|$)', text, re.IGNORECASE)
        if match:
            words = [w.strip() for w in match.group(1).split(",") if w.strip()]
            trigger_words.extend(words)
        
        # Паттерн 4: Просто список слов через запятую после ключевого слова
        if not trigger_words:
            # Ищем слова, которые могут быть триггерами (например, после ":" или "=")
            lines = text.split("\n")
            for line in lines:
                if ":" in line or "=" in line:
                    # Пробуем извлечь слова после разделителя
                    parts = re.split(r'[:=]', line, maxsplit=1)
                    if len(parts) > 1:
                        words = [w.strip() for w in parts[1].split(",") if w.strip()]
                        # Фильтруем короткие слова и числа
                        words = [w for w in words if len(w) > 1 and not w.isdigit()]
                        trigger_words.extend(words[:5])  # Берём максимум 5 слов
        
    except Exception:
        pass
    
    return trigger_words[:20]  # Ограничиваем до 20 слов


def _calculate_file_hash(filepath: str) -> str:
    """Вычисляет CKPT SHA256 хэш файла.
    
    Args:
        filepath: Путь к файлу
    
    Returns:
        str: Хэш в hex формате (первая часть)
    """
    try:
        import hashlib
        import os
        
        # Проверка существования файла
        if not os.path.exists(filepath):
            logger.warning(f"[HASH] File not found: {filepath}")
            return ""
        
        file_size = os.path.getsize(filepath)
        logger.info(f"[HASH] Calculating hash for: {filepath} ({file_size} bytes)")
        
        sha256_hash = hashlib.sha256()
        with open(filepath, "rb") as f:
            # Читаем файл частями для экономии памяти
            for chunk in iter(lambda: f.read(4096 * 16), b""):
                sha256_hash.update(chunk)
        
        # Возвращаем первые 10 символов (как на Civitai)
        full_hash = sha256_hash.hexdigest()
        short_hash = full_hash[:10]
        logger.info(f"[HASH] Full hash: {full_hash}, Short hash: {short_hash}")
        return short_hash
    except Exception as e:
        logger.warning(f"[HASH] Failed to calculate hash for {filepath}: {e}")
        import traceback
        logger.warning(traceback.format_exc())
        return ""


# ============================================
# NODE CLASS MAPPINGS для ComfyUI
# ============================================

NODE_CLASS_MAPPINGS = {
    "KelaJit_LoraLoader": KelaJitLoraLoader,
    "KelaJit_LoraLoaderSimple": KelaJitLoraLoaderSimple,
    "KelaJit_LoraExtractor": KelaJitLoraExtractor,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "KelaJit_LoraLoader": "LoRA Loader (JS)",
    "KelaJit_LoraLoaderSimple": "LoRA Loader (Simple)",
    "KelaJit_LoraExtractor": "LoRA Extractor (Config)",
}

# Register endpoint for receiving data from JS
def register_loraloader_endpoint() -> None:
    from server import PromptServer  # type: ignore
    from aiohttp import web
    import json
    
    # ==================== CACHE ENDPOINTS ====================
    
    @PromptServer.instance.routes.post("/kelajit/lora-cache/save")
    async def save_lora_cache(request: web.Request) -> web.Response:
        """Save LoRA info (info.json + images) to cache folder"""
        try:
            data = await request.json()
            lora_name = data.get("lora_name", "")
            cache_data = data.get("data", {})
            
            if not lora_name:
                return web.json_response({"success": False, "error": "lora_name required"}, status=400)
            
            # Create cache folder: ComfyUI_KelaJit/loras/{loraName}/
            import os
            cache_base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loras")
            lora_cache_folder = os.path.join(cache_base, lora_name)
            
            if not os.path.exists(lora_cache_folder):
                os.makedirs(lora_cache_folder, exist_ok=True)
            
            # Save info.json
            info_json_path = os.path.join(lora_cache_folder, "info.json")
            with open(info_json_path, "w", encoding="utf-8") as f:
                json.dump(cache_data, f, ensure_ascii=False, indent=2)
            
            logger.info(f"[CACHE] Saved info.json for {lora_name}: {info_json_path}")
            return web.json_response({"success": True, "path": info_json_path})
        except Exception as e:
            logger.error(f"[CACHE] Error saving cache: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return web.json_response({"success": False, "error": str(e)}, status=500)
    
    @PromptServer.instance.routes.get("/kelajit/lora-cache/load")
    async def load_lora_cache(request: web.Request) -> web.Response:
        """Load LoRA info from cache folder"""
        try:
            lora_name = request.query.get("name", "")
            
            if not lora_name:
                return web.json_response({"success": False, "data": None})
            
            # Load from cache folder
            import os
            cache_base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loras")
            info_json_path = os.path.join(cache_base, lora_name, "info.json")
            
            if not os.path.exists(info_json_path):
                return web.json_response({"success": False, "data": None})
            
            with open(info_json_path, "r", encoding="utf-8") as f:
                cache_data = json.load(f)
            
            logger.info(f"[CACHE] Loaded info.json for {lora_name}")
            return web.json_response({"success": True, "data": cache_data})
        except Exception as e:
            logger.error(f"[CACHE] Error loading cache: {e}")
            return web.json_response({"success": False, "error": str(e), "data": None}, status=500)

    @PromptServer.instance.routes.post("/kelajit/lora-cache/image")
    async def save_lora_image(request: web.Request) -> web.Response:
        """Save image to LoRA cache folder (multipart form data)"""
        try:
            # Читаем multipart данные правильно для aiohttp
            data = await request.post()
            lora_name = data.get("lora_name", "")
            image_file = data.get("image")  # type: ignore
            
            if not lora_name or not image_file:
                return web.json_response({"success": False, "error": "lora_name and image required"}, status=400)
            
            # Create cache folder
            import os
            cache_base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loras")
            lora_cache_folder = os.path.join(cache_base, lora_name)  # type: ignore[arg-type]
            
            if not os.path.exists(lora_cache_folder):
                os.makedirs(lora_cache_folder, exist_ok=True)
            
            # Save image
            import uuid
            # image_file.filename может быть None или str
            filename = getattr(image_file, 'filename', 'image.png') or 'image.png'  # type: ignore
            image_ext = os.path.splitext(filename)[1] or ".png"
            image_filename = f"{uuid.uuid4().hex[:8]}{image_ext}"
            image_path = os.path.join(lora_cache_folder, image_filename)
            
            with open(image_path, "wb") as f:
                f.write(image_file.file.read())  # type: ignore
            
            logger.info(f"[CACHE] Saved image for {lora_name}: {image_filename}")
            return web.json_response({"success": True, "filename": image_filename})
        except Exception as e:
            logger.error(f"[CACHE] Error saving image: {e}")
            return web.json_response({"success": False, "error": str(e)}, status=500)
    
    # ==================== EXISTING ENDPOINT ====================
    
    @PromptServer.instance.routes.post("/kelajit/loraloader/update")
    async def kelajit_lora_loader_update(request: web.Request) -> web.Response:
        """Receive LoRA values from JS and store them in both KelaJitLoraLoader and KelaJitLoraExtractor"""
        try:
            data = await request.json()
            node_id = str(data.get("node_id", ""))
            
            # Новый формат: массив LoRA
            loras_list = data.get("loras", [])
            
            logger.info(f"[JS] Received {len(loras_list)} LoRAs from node {node_id}")
            logger.info(f"[JS] Raw data: {loras_list}")
            
            # Store in KelaJitLoraExtractor class variables (для extractor с массивом)
            if loras_list:
                # Конвертируем в формат, который ожидает Python
                formatted_loras = []
                for lora in loras_list:
                    triggers = lora.get("triggers", "")
                    logger.info(f"[JS] Processing LoRA: {lora.get('lora_name')}, triggers field: '{triggers}', type: {type(triggers)}")
                    formatted_loras.append({
                        "lora_name": lora.get("lora_name", "None"),
                        "lora_strength": float(lora.get("strength", 1.0)),
                        "enabled": lora.get("enabled", True),
                        "lora_triggers": triggers
                    })
                    logger.info(f"[JS] LoRA: {lora.get('lora_name')} triggers: '{triggers}'")
                KelaJitLoraExtractor.last_loras = formatted_loras
                logger.info(f"[JS] Stored {len(formatted_loras)} LoRAs (new format)")
                logger.info(f"[JS] Final formatted: {formatted_loras}")
            else:
                KelaJitLoraExtractor.last_loras = []
                logger.info(f"[JS] Cleared LoRAs (empty array)")
            
            return web.json_response({"success": True})
        except Exception as e:
            logger.error(f"[JS] API error: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return web.json_response({"success": False, "error": str(e)}, status=500)

    # ==================== VIEW ENDPOINT ====================
    
    @PromptServer.instance.routes.get("/kelajit/view")
    async def view_image(request: web.Request) -> web.Response:
        """View cached image file"""
        try:
            filename = request.query.get("filename", "")
            
            # DEBUG LOGGING
            logger.info(f"[VIEW] Request received with filename: {filename}")
            
            if not filename:
                logger.warning(f"[VIEW] No filename provided")
                return web.Response(status=400, text="filename required")
            
            # Resolve full path
            import os
            cache_base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loras")
            full_path = os.path.join(cache_base, filename)
            
            # Security check: ensure path is within cache_base
            full_path = os.path.abspath(full_path)
            cache_base_abs = os.path.abspath(cache_base)
            
            logger.info(f"[VIEW] cache_base: {cache_base_abs}")
            logger.info(f"[VIEW] full_path: {full_path}")
            logger.info(f"[VIEW] File exists: {os.path.exists(full_path)}")
            
            if not full_path.startswith(cache_base_abs):
                logger.warning(f"[VIEW] Access denied - path outside cache base")
                return web.Response(status=403, text="Access denied")
            
            if not os.path.exists(full_path):
                logger.error(f"[VIEW] File not found: {full_path}")
                # List directory to debug
                try:
                    parent_dir = os.path.dirname(full_path)
                    if os.path.exists(parent_dir):
                        files = os.listdir(parent_dir)
                        logger.error(f"[VIEW] Parent dir contents: {files}")
                except Exception as list_err:
                    logger.error(f"[VIEW] Failed to list parent dir: {list_err}")
                return web.Response(status=404, text="File not found")
            
            # Determine content type
            ext = os.path.splitext(filename)[1].lower()
            content_type = "image/png"
            if ext == ".jpg" or ext == ".jpeg":
                content_type = "image/jpeg"
            elif ext == ".webp":
                content_type = "image/webp"
            elif ext == ".mp4":
                content_type = "video/mp4"
            elif ext == ".webm":
                content_type = "video/webm"
            
            # Read and return file
            with open(full_path, "rb") as f:
                image_data = f.read()
            
            logger.info(f"[VIEW] Successfully returned image: {filename} ({len(image_data)} bytes)")
            return web.Response(body=image_data, content_type=content_type)
        except Exception as e:
            logger.error(f"[VIEW] Error: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return web.Response(status=500, text=str(e))
    
    # ==================== CIVITAI PROXY ENDPOINT ====================
    
    @PromptServer.instance.routes.get("/kelajit/civitai/download-image")
    async def civitai_download_image(request: web.Request) -> web.Response:
        """Proxy endpoint for downloading images/videos from Civitai (avoids CORS)"""
        try:
            image_url = request.query.get("url", "")
            
            if not image_url:
                return web.json_response({"success": False, "error": "url required"}, status=400)
            
            import aiohttp
            
            # Increase timeout for large video files (up to 2 minutes total)
            timeout = aiohttp.ClientTimeout(total=120, connect=30)
            
            async with aiohttp.ClientSession() as session:
                async with session.get(image_url, timeout=timeout, allow_redirects=True) as resp:
                    if resp.status != 200:
                        logger.warning(f"[CIVITAI-IMG] Failed to download: {image_url}, status: {resp.status}")
                        return web.json_response({"success": False, "error": f"HTTP {resp.status}"}, status=resp.status)
                    
                    # Determine content type
                    content_type = resp.headers.get("Content-Type", "application/octet-stream")
                    
                    # Stream large files in chunks to avoid memory issues
                    data = bytearray()
                    async for chunk in resp.content.iter_chunked(65536):
                        data.extend(chunk)
                    
                    return web.Response(
                        body=bytes(data),
                        content_type=content_type
                    )
        except Exception as e:
            logger.error(f"[CIVITAI-IMG] Error: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return web.json_response({"success": False, "error": str(e)}, status=500)
    
    async def _fetch_civitai_lora_info(lora_name: str, save_to_cache: bool = False, force_download: bool = False) -> dict:
        """Внутренняя функция для получения информации о LoRA с Civitai"""
        try:
            import aiohttp
            import os
            import json
            import re
            import hashlib
            import uuid
            
            # Получить путь к файлу LoRA
            lora_path = folder_paths.get_full_path("loras", lora_name)
            if not lora_path:
                return {"success": False, "error": "LoRA not found", "data": None}
            
            # Вычисляем хэш файла
            def _calculate_file_hash(filepath):
                sha256 = hashlib.sha256()
                with open(filepath, "rb") as f:
                    for chunk in iter(lambda: f.read(8192), b""):
                        sha256.update(chunk)
                return sha256.hexdigest()
            
            file_hash = _calculate_file_hash(lora_path)
            logger.info(f"[CIVITAI] File hash for {lora_name}: {file_hash[:16]}...")
            
            # Определяем папку кэша
            cache_base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loras")
            lora_cache_folder = os.path.join(cache_base, lora_name)
            info_json_path = os.path.join(lora_cache_folder, "info.json")
            
            # Загружаем старый кэш если есть
            old_cache = None
            if os.path.exists(info_json_path):
                with open(info_json_path, "r", encoding="utf-8") as f:
                    old_cache = json.load(f)
                logger.info(f"[CIVITAI] Loaded old cache for {lora_name}")
            
            # Если force_download - удаляем старый кэш
            if force_download and os.path.exists(info_json_path):
                logger.info(f"[CIVITAI] Force download - removing old cache: {info_json_path}")
                os.remove(info_json_path)
                old_cache = None
            
            timeout = aiohttp.ClientTimeout(total=30)
            
            async with aiohttp.ClientSession() as session:
                # Сначала пробуем поиск по хэшу
                model_data = None
                if file_hash:
                    search_url = f"https://civitai.com/api/v1/model-versions/by-hash/{file_hash}"
                    async with session.get(search_url, timeout=timeout) as resp:
                        if resp.status == 200:
                            model_data = await resp.json()
                            logger.info(f"[CIVITAI] Found by hash")
                
                # Если не нашли по хэшу, пробуем поиск по имени
                if not model_data:
                    search_url = f"https://civitai.com/api/v1/models?q={lora_name}"
                    async with session.get(search_url, timeout=timeout) as resp:
                        if resp.status != 200:
                            return {"success": False, "error": "Search failed", "data": None}
                        
                        search_data = await resp.json()
                        
                        if not search_data.get("items") or len(search_data["items"]) == 0:
                            return {"success": False, "error": "No results", "data": None}
                        
                        first_item = search_data["items"][0]
                        model_version_id = first_item.get("modelVersions", [{}])[0].get("id") if first_item.get("modelVersions") else None
                        
                        if not model_version_id:
                            return {"success": False, "error": "No version found", "data": None}
                        
                        version_url = f"https://civitai.com/api/v1/model-versions/{model_version_id}"
                        async with session.get(version_url, timeout=timeout) as version_resp:
                            if version_resp.status != 200:
                                return {"success": False, "error": "Version fetch failed", "data": None}
                            
                            model_data = await version_resp.json()
                            logger.info(f"[CIVITAI] Found by name")
                
                if not model_data:
                    return {"success": False, "error": "Not found", "data": None}
                
                # Initialize date at top level so it's always defined
                created_at = 0
                
                # Extract info from version data first
                trained_words = model_data.get("trainedWords", [])
                base_model = model_data.get("baseModel", "Unknown")
                description = model_data.get("description", "") or ""
                model_name = model_data.get("name", lora_name)
                model_id = model_data.get("modelId")
                civitai_url = f"https://civitai.com/models/{model_id}" if model_id else ""
                
                # Try date from version data (model-versions API)
                version_date = model_data.get("createdAt") or model_data.get("publishedAt")
                if version_date:
                    try:
                        from datetime import datetime
                        dt = datetime.fromisoformat(version_date.replace("Z", "+00:00"))
                        created_at = int(dt.timestamp() * 1000)
                        logger.info(f"[CIVITAI] Version date for {lora_name}: {version_date} -> {created_at}")
                    except Exception as e:
                        logger.warning(f"[CIVITAI] Failed to parse version date '{version_date}': {e}")
                
                # Model-level metadata
                model_tags = []
                model_nsfw_level = model_data.get("nsfwLevel", 0)
                download_count = 0
                thumbs_up_count = 0
                
                if model_id:
                    model_url = f"https://civitai.com/api/v1/models/{model_id}"
                    async with session.get(model_url, timeout=timeout) as model_resp:
                        if model_resp.status == 200:
                            parent_model = await model_resp.json()
                            model_tags = parent_model.get("tags", [])
                            model_nsfw_level = parent_model.get("nsfwLevel", model_nsfw_level)
                            parent_stats = parent_model.get("stats") or {}
                            download_count = parent_stats.get("downloadCount", 0)
                            thumbs_up_count = parent_stats.get("thumbsUpCount", 0)
                            
                            # Override date from parent model if available
                            parent_date = parent_model.get("publishedAt") or parent_model.get("createdAt")
                            if parent_date:
                                try:
                                    from datetime import datetime
                                    dt = datetime.fromisoformat(parent_date.replace("Z", "+00:00"))
                                    created_at = int(dt.timestamp() * 1000)
                                    logger.info(f"[CIVITAI] Parent model date for {lora_name}: {parent_date} -> {created_at}")
                                except Exception as e:
                                    logger.warning(f"[CIVITAI] Failed to parse parent date '{parent_date}': {e}")
                        else:
                            logger.warning(f"[CIVITAI] Parent model fetch failed: {model_resp.status}")
                
                logger.info(f"[CIVITAI] Final createdAt for {lora_name}: {created_at}")
                
                # Extract strength
                strength_min = 0.9
                strength_max = 1.5
                if description:
                    strength_match = re.search(r'strength.*?([0-9]+\.?[0-9]*)\s*[-–—to]\s*([0-9]+\.?[0-9]*)', description, re.IGNORECASE)
                    if strength_match:
                        try:
                            min_str = strength_match.group(1).strip()
                            max_str = strength_match.group(2).strip()
                            # Проверяем, что это не просто точка
                            if min_str and max_str and min_str != '.' and max_str != '.':
                                strength_min = float(min_str)
                                strength_max = float(max_str)
                        except (ValueError, AttributeError):
                            pass  # Оставляем дефолтные значения
                
                # Smart meta extraction
                def _smart_meta_get(meta, *keys):
                    for key in keys:
                        val = meta.get(key)
                        if val is not None and val != "":
                            return val
                    return None
                
                # Get images (without downloading)
                images = []
                for img in model_data.get("images", [])[:10]:
                    meta = img.get("meta") or {}
                    
                    image_id = img.get("id") or meta.get("imageId") or ""
                    if image_id and image_id != "None":
                        civitai_image_url = f"{civitai_url}/images/{image_id}" if civitai_url else ""
                    else:
                        civitai_image_url = civitai_url
                    
                    img_metadata = img.get("metadata") or {}
                    img_size_bytes = img_metadata.get("size", 0)
                    
                    images.append({
                        "url": img.get("url", ""),
                        "civitaiUrl": meta.get("civitaiLink") or civitai_image_url,
                        "imageId": image_id,
                        "hash": img.get("hash", ""),
                        "size": img_size_bytes,
                        "width": img.get("width", 0),
                        "height": img.get("height", 0),
                        "type": img.get("type", "image"),
                        "nsfwLevel": img.get("nsfwLevel", 0),
                        "seed": _smart_meta_get(meta, "seed", "Seed"),
                        "positive": _smart_meta_get(meta, "prompt", "positive", "Prompt", "Positive prompt"),
                        "negative": _smart_meta_get(meta, "negativePrompt", "negative", "Negative prompt"),
                        "steps": _smart_meta_get(meta, "steps", "Steps"),
                        "sampler": _smart_meta_get(meta, "sampler", "Sampler"),
                        "cfg": _smart_meta_get(meta, "cfgScale", "cfg", "CFG scale"),
                        "model": _smart_meta_get(meta, "Model", "model"),
                        "resources": _smart_meta_get(meta, "resources", "Resources"),
                        "software": _smart_meta_get(meta, "Version", "software"),
                    })
                
                # Сохраняем результат (без скачивания картинок - это делает JS)
                result = {
                    "file": lora_name,
                    "hash": file_hash or "",
                    "civitai": civitai_url,
                    "name": model_name,
                    "baseModel": base_model,
                    "triggers": trained_words,
                    "triggersForFlow": [],
                    "strengthMin": strength_min,
                    "strengthMax": strength_max,
                    "additionalNote": description,
                    "tags": model_tags,
                    "downloadCount": download_count,
                    "thumbsUpCount": thumbs_up_count,
                    "nsfwLevel": model_nsfw_level,
                    "createdAt": created_at,   # ← добавь эту строку
                    "images": images  # Возвращаем только URL, JS скачает их сам
                }
                
                # Сохранить в кэш, если запрошено
                if save_to_cache:
                    cache_base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loras")
                    lora_cache_folder = os.path.join(cache_base, lora_name)
                    
                    if not os.path.exists(lora_cache_folder):
                        os.makedirs(lora_cache_folder, exist_ok=True)
                    
                    info_json_path = os.path.join(lora_cache_folder, "info.json")
                    with open(info_json_path, "w", encoding="utf-8") as f:
                        json.dump(result, f, ensure_ascii=False, indent=2)
                    
                    logger.info(f"[CIVITAI] ✓ Saved cache for {lora_name}")
                
                return {"success": True, "data": result}
        except Exception as e:
            logger.error(f"[CIVITAI] Error: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return {"success": False, "error": str(e), "data": None}
    
    @PromptServer.instance.routes.get("/kelajit/civitai/search")
    async def civitai_search(request: web.Request) -> web.Response:
        """Proxy endpoint for Civitai API search (avoids CORS issues)"""
        try:
            lora_name = request.query.get("name", "")
            save_to_cache = request.query.get("save_to_cache", "false").lower() == "true"
            
            if not lora_name:
                return web.json_response({"success": False, "data": None})
            
            result = await _fetch_civitai_lora_info(lora_name, save_to_cache)
            
            if result["success"]:
                return web.json_response(result)
            else:
                return web.json_response(result, status=404 if "Not found" in result.get("error", "") else 500)
        except Exception as e:
            logger.error(f"[CIVITAI] Error: {e}")
            return web.json_response({"success": False, "error": str(e), "data": None}, status=500)
    
    @PromptServer.instance.routes.post("/kelajit/civitai/update-cache")
    async def civitai_update_cache(request: web.Request) -> web.Response:
        """Update cache for a specific LoRA by fetching from Civitai"""
        try:
            data = await request.json()
            lora_name = data.get("lora_name", "")
            
            if not lora_name:
                return web.json_response({"success": False, "error": "lora_name required"}, status=400)
            
            logger.info(f"[CIVITAI] Updating cache for: {lora_name}")
            result = await _fetch_civitai_lora_info(lora_name, save_to_cache=True)
            
            if result["success"]:
                return web.json_response(result)
            else:
                return web.json_response(result, status=404 if "Not found" in result.get("error", "") else 500)
        except Exception as e:
            logger.error(f"[CIVITAI] Error: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return web.json_response({"success": False, "error": str(e)}, status=500)
    
# Register endpoint on import
try:
    register_loraloader_endpoint()
    logger.info("[ENDPOINTS] All endpoints registered successfully")
except Exception as e:
    logger.error(f"Failed to register endpoint: {e}")
