// ComfyUI_KelaJit
// KelaJit LoRA Loader - Custom UI Widget with Civitai Integration
// License: GPL-3.0

import { app } from "../../scripts/app.js";

const NODE_ID = "KelaJit_LoraLoader";
const NODE_CONFIG = {
    extName: "KelaJit.LoRALoader",
    logPrefix: "LoRALoader"
};

// ==================== CACHE MANAGEMENT ====================

const CACHE_BASE_PATH = "loras";

// Global state for current LoRA
let currentLoraInfo = null;
let currentLoraData = null;

// ==================== CACHE API FUNCTIONS ====================

async function loadLoraFromCache(loraName) {
    try {
        const url = `/kelajit/lora-cache/load?name=${encodeURIComponent(loraName)}`;
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
            console.warn(`[${NODE_CONFIG.logPrefix}] Cache load failed with status: ${response.status}`);
            return null;
        }
        
        const data = await response.json();
        if (data.success && data.data) {
            console.log(`[${NODE_CONFIG.logPrefix}] Loaded cache for ${loraName}`);
            
            // DEBUG: Log the images from cache
            if (data.data.images && data.data.images.length > 0) {
                console.log(`[${NODE_CONFIG.logPrefix}] Cache has ${data.data.images.length} images:`);
                data.data.images.forEach((img, idx) => {
                    console.log(`  [${NODE_CONFIG.logPrefix}] Image ${idx}: localFile=${img.localFile || 'N/A'}`);
                });
            }
            
            // Normalize paths: ensure all localFile paths are in correct format
            if (data.data.images) {
                data.data.images = data.data.images.map(img => {
                    if (img.localFile) {
                        let path = img.localFile;
                        // Remove any leading "loras/" prefix (we don't need it, Python adds it)
                        if (path.startsWith("loras/")) {
                            path = path.replace("loras/", "");
                        }
                        // Remove any leading "ComfyUI_KelaJit/" prefix
                        if (path.startsWith("ComfyUI_KelaJit/")) {
                            path = path.replace("ComfyUI_KelaJit/", "");
                        }
                        return { ...img, localFile: path };
                    }
                    return img;
                });
            }
            
            return data.data;
        }
        return null;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error loading cache:`, e.message);
        return null;
    }
}

async function saveLoraToCache(loraName, cacheData) {
    try {
        const url = "/kelajit/lora-cache/save";
        const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lora_name: loraName, data: cacheData })
        });
        
        if (!response.ok) {
            console.error(`[${NODE_CONFIG.logPrefix}] Failed to save cache`);
            return false;
        }
        
        const result = await response.json();
        if (result.success) {
            console.log(`[${NODE_CONFIG.logPrefix}] Saved cache for ${loraName}`);
            return true;
        }
        return false;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error saving cache:`, e.message);
        return false;
    }
}

async function saveLoraImage(loraName, imageBlob, imageName) {
    try {
        const formData = new FormData();
        formData.append("lora_name", loraName);
        formData.append("image", imageBlob, imageName);
        
        const url = "/kelajit/lora-cache/image";
        const response = await fetch(url, {
            method: "POST",
            body: formData
        });
        
        if (!response.ok) {
            console.error(`[${NODE_CONFIG.logPrefix}] Failed to save image`);
            return null;
        }
        
        const result = await response.json();
        if (result.success) {
            console.log(`[${NODE_CONFIG.logPrefix}] Saved image: ${result.filename}`);
            return result.filename;
        }
        return null;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error saving image:`, e.message);
        return null;
    }
}

// ==================== CIVITAI API FUNCTIONS ====================

async function fetchCivitaiLoraInfo(loraName) {
    try {
        console.log(`[${NODE_CONFIG.logPrefix}] Fetching from Civitai via proxy...`);
        
        // Use Python proxy endpoint to avoid CORS issues
        const url = `/kelajit/civitai/search?name=${encodeURIComponent(loraName)}`;
        const response = await fetch(url, { cache: "no-store" });
        
        if (!response.ok) {
            console.error(`[${NODE_CONFIG.logPrefix}] Civitai API error: ${response.status}`);
            return null;
        }
        
        const result = await response.json();
        
        if (!result.success || !result.data) {
            console.warn(`[${NODE_CONFIG.logPrefix}] LoRA not found on Civitai: ${loraName}`);
            return null;
        }
        
        const modelData = result.data;
        console.log(`[${NODE_CONFIG.logPrefix}] Found LoRA on Civitai: ${modelData.name}`);
        
        return modelData;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error fetching Civitai info:`, e.message);
        return null;
    }
}

async function downloadAndCacheImages(loraName, images) {
    try {
        console.log(`[${NODE_CONFIG.logPrefix}] Downloading ${images.length} images for ${loraName}`);
        
        const downloadedImages = [];
        let successCount = 0;
        let failCount = 0;
        
        for (const img of images) {
            try {
                // Use Python proxy endpoint to download image (avoids CORS)
                const downloadUrl = `/kelajit/civitai/download-image?url=${encodeURIComponent(img.url)}`;
                const imgResp = await fetch(downloadUrl);
                
                if (!imgResp.ok) {
                    console.warn(`[${NODE_CONFIG.logPrefix}] Failed to download image: ${imgResp.status} - ${img.url}`);
                    failCount++;
                    continue;
                }
                
                const blob = await imgResp.blob();
                
                // Определяем расширение по Content-Type из ответа
                const contentType = blob.type;
                let ext = ".png";
                if (contentType === "video/mp4") ext = ".mp4";
                else if (contentType === "image/jpeg") ext = ".jpg";
                else if (contentType === "image/webp") ext = ".webp";
                else if (contentType === "image/png") ext = ".png";
                else if (contentType === "image/gif") ext = ".gif";
                
                const imageName = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}${ext}`;
                console.log(`[${NODE_CONFIG.logPrefix}] Saving as ${imageName} (type: ${contentType})`);
                
                // Save to cache
                const localFilename = await saveLoraImage(loraName, blob, imageName);
                if (localFilename) {
                    // Build the relative path for the view endpoint
                    const relativePath = `${loraName}/${localFilename}`;
                    console.log(`[${NODE_CONFIG.logPrefix}] Saved image with path: ${relativePath}`);
                    
                    downloadedImages.push({
                        ...img,
                        localFile: relativePath
                    });
                    successCount++;
                } else {
                    failCount++;
                }
            } catch (e) {
                console.warn(`[${NODE_CONFIG.logPrefix}] Error downloading image:`, e.message, img.url);
                failCount++;
            }
        }
        
        console.log(`[${NODE_CONFIG.logPrefix}] Downloaded ${successCount}/${images.length} images, ${failCount} failed`);
        return downloadedImages;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error downloading images:`, e.message);
        return [];
    }
}

// ==================== UI FUNCTIONS ====================

async function fetchLoras() {
    try {
        const url = "/kelajit/loras/list";
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) return [];
        
        const data = await response.json();
        if (data.success && data.loras && Array.isArray(data.loras)) {
            return data.loras.sort();
        }
        return [];
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error fetching LoRAs:`, e.message);
        return [];
    }
}

async function sendValuesToPython(nodeId, values) {
    try {
        console.log(`[${NODE_CONFIG.logPrefix}] Sending to Python:`, values);
        await fetch("/kelajit/loraloader/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ node_id: nodeId, ...values })
        });
        console.log(`[${NODE_CONFIG.logPrefix}] Sent successfully`);
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Failed to send values to Python:`, e);
    }
}

let _lastSendTime = 0;
async function sendValuesWithDebounce(nodeId, values) {
    const now = Date.now();
    if (now - _lastSendTime < 100) return;
    _lastSendTime = now;
    await sendValuesToPython(nodeId, values);
}

// ==================== MODAL FOR IMAGE PREVIEW ====================

function createImageModal() {
    const modal = document.createElement("div");
    modal.id = "kelajit-lora-modal";
    modal.style.cssText = "display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.9);z-index:9999;align-items:center;justify-content:center;";
    
    const content = document.createElement("div");
    content.style.cssText = "max-width:90%;max-height:90%;overflow:auto;background:#222;padding:20px;border-radius:8px;position:relative;";
    
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "✕";
    closeBtn.style.cssText = "position:absolute;top:10px;right:10px;background:#444;color:#fff;border:none;padding:8px 12px;border-radius:4px;cursor:pointer;font-size:1.2rem;z-index:10;";
    closeBtn.addEventListener("click", () => { modal.style.display = "none"; });
    
    // Контейнер для медиа (картинка или видео)
    const mediaWrapper = document.createElement("div");
    mediaWrapper.style.cssText = "max-width:100%;max-height:60vh;display:flex;justify-content:center;";
    
    const infoDiv = document.createElement("div");
    infoDiv.style.cssText = "margin-top:15px;color:#ddd;font-size:0.9rem;line-height:1.5;";
    
    const promptDiv = document.createElement("div");
    promptDiv.style.cssText = "margin-top:15px;";
    
    // Клик по фону закрывает модальное окно
    modal.addEventListener("click", (e) => {
        if (e.target === modal) {
            modal.style.display = "none";
        }
    });
    
    content.style.position = "relative";
    content.appendChild(closeBtn);
    content.appendChild(mediaWrapper);
    content.appendChild(infoDiv);
    content.appendChild(promptDiv);
    modal.appendChild(content);
    
    document.body.appendChild(modal);
    
    return {
        show: (imageUrl, imageData) => {
            const isVideo = imageData.isVideo || (imageData.url && imageData.url.endsWith(".mp4"));
            
            console.log(`[${NODE_CONFIG.logPrefix}] Modal showing: ${imageUrl}, isVideo: ${isVideo}`);
            
            // Очищаем старый контент
            mediaWrapper.innerHTML = "";
            
            if (isVideo) {
                const video = document.createElement("video");
                video.controls = true;
                video.autoplay = true;
                video.loop = true;
                video.style.cssText = "max-width:100%;max-height:60vh;display:block;margin:0 auto;border-radius:4px;";
                video.src = imageUrl;
                mediaWrapper.appendChild(video);
            } else {
                const img = document.createElement("img");
                img.style.cssText = "max-width:100%;max-height:60vh;display:block;margin:0 auto;border-radius:4px;";
                img.src = imageUrl;
                mediaWrapper.appendChild(img);
            }
            
            let infoText = `<strong>${imageData.name || 'Image'}</strong><br><br>`;
            
            // Image URL
            if (imageData.url) {
                infoText += `📷 <a href="${imageData.url}" target="_blank" style="color:#4a9eff;">Посмотреть оригинал</a><br><br>`;
            }
            
            // Base Model
            if (imageData.baseModel) {
                infoText += `<span style="color:#aaa;">LoRA Base Model:</span> <span style="color:#4a9eff;font-weight:bold;">${imageData.baseModel}</span><br>`;
            }
            
            // Generation Model
            if (imageData.model) {
                infoText += `<span style="color:#aaa;">Generation Model:</span> <span style="color:#9f4a4a;font-weight:bold;">${imageData.model}</span><br>`;
            }
            
            infoText += `<br><a href="${imageData.civitaiUrl}" target="_blank" style="color:#4a9eff;">${imageData.civitaiUrl}</a><br><br>`;
            
            // Image details
            if (imageData.width && imageData.height) {
                infoText += `Size: ${imageData.width}x${imageData.height}<br>`;
            }
            if (imageData.type && imageData.type !== "image") {
                infoText += `Type: ${imageData.type}<br>`;
            }
            if (imageData.seed) infoText += `Seed: ${imageData.seed}<br>`;
            if (imageData.steps) infoText += `Steps: ${imageData.steps}<br>`;
            if (imageData.sampler) infoText += `Sampler: ${imageData.sampler}<br>`;
            if (imageData.cfg) infoText += `CFG: ${imageData.cfg}<br>`;
            if (imageData.imageId) {
                infoText += `<a href="https://civitai.com/images/${imageData.imageId}" target="_blank" style="color:#4a9eff;">🖼️ Open on Civitai</a><br><br>`;
            }
            
            // Resources (other models/LoRA used)
            if (imageData.resources && imageData.resources.length > 0) {
                infoText += `<br><strong>Used Resources:</strong><br>`;
                imageData.resources.forEach((res, idx) => {
                    let resInfo = `${res.name || 'Unknown'}`;
                    if (res.type) resInfo += ` (${res.type})`;
                    if (res.hash) resInfo += ` [${res.hash}]`;
                    if (res.url) {
                        infoText += `• <a href="${res.url}" target="_blank" style="color:#4a9eff;">${resInfo}</a><br>`;
                    } else {
                        infoText += `• ${resInfo}<br>`;
                    }
                });
            }
            
            infoDiv.innerHTML = infoText;
            
            // Prompts
            let promptText = "";
            if (imageData.positive) {
                promptText += `<strong>Positive Prompt:</strong><br><textarea readonly style="width:100%;margin-top:5px;padding:8px;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:4px;font-size:0.85rem;" rows="4">${imageData.positive}</textarea>`;
            }
            if (imageData.negative) {
                promptText += `<br><strong>Negative Prompt:</strong><br><textarea readonly style="width:100%;margin-top:5px;padding:8px;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:4px;font-size:0.85rem;" rows="3">${imageData.negative}</textarea>`;
            }
            promptDiv.innerHTML = promptText;
            
            modal.style.display = "flex";
        }
    };
}

// Lazy initialize modal
let imageModal = null;
function getImageModal() {
    if (!imageModal) {
        imageModal = createImageModal();
    }
    return imageModal;
}

// ==================== MAIN UI CREATION ====================

function createCustomUI(node, loras = [], nodeId) {
    const container = document.createElement("div");
    container.style.cssText = "width:100%;background:#222;border:1px solid #444;border-radius:6px;padding:10px;margin:5px 0;font-family:Arial,sans-serif;";
    
    // Row 1: Checkbox + Select + Slider + Info Button
    const row1 = document.createElement("div");
    row1.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:10px;";
    
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.id = `lora-enabled-${nodeId}`;
    checkbox.style.cssText = "width:20px;height:20px;cursor:pointer;";
    
    const select = document.createElement("select");
    select.id = `lora-select-${nodeId}`;
    select.style.cssText = "flex:1;padding:6px 10px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.9rem;cursor:pointer;";
    select.innerHTML = '<option value="None">None</option>';
    
    const sliderContainer = document.createElement("div");
    sliderContainer.style.cssText = "display:flex;align-items:center;gap:4px;flex:1;";
    
    const slider = document.createElement("input");
    slider.type = "range";
    slider.id = `lora-slider-${nodeId}`;
    slider.min = "0";
    slider.max = "3";
    slider.step = "0.05";
    slider.value = 1.0;
    slider.style.cssText = "flex:2;cursor:pointer;";
    
    const strengthValue = document.createElement("span");
    strengthValue.id = `lora-strength-value-${nodeId}`;
    strengthValue.style.cssText = "min-width:45px;text-align:right;font-size:0.9rem;color:#ddd;font-weight:bold;";
    strengthValue.textContent = "1.00";
    
    sliderContainer.append(slider, strengthValue);
    
    const infoBtn = document.createElement("button");
    infoBtn.id = `lora-info-btn-${nodeId}`;
    infoBtn.textContent = "ℹ️";
    infoBtn.title = "Fetch LoRA info from Civitai";
    infoBtn.style.cssText = "padding:6px 10px;background:#666;color:#ddd;border:1px solid #555;border-radius:4px;cursor:pointer;font-size:1rem;min-width:40px;";
    
    row1.append(checkbox, select, sliderContainer, infoBtn);
    container.append(row1);
    
    // Row 2: Strength Range (read-only)
    const strengthRangeRow = document.createElement("div");
    strengthRangeRow.style.cssText = "margin-bottom:10px;";
    const strengthRangeLabel = document.createElement("label");
    strengthRangeLabel.textContent = "Recommended Strength:";
    strengthRangeLabel.style.cssText = "display:block;font-size:0.8rem;color:#aaa;margin-bottom:4px;";
    const strengthRangeInput = document.createElement("input");
    strengthRangeInput.id = `lora-strength-range-${nodeId}`;
    strengthRangeInput.type = "text";
    strengthRangeInput.readOnly = true;
    strengthRangeInput.value = "—";
    strengthRangeInput.style.cssText = "width:100%;padding:6px;background:#1a1a1a;color:#aaa;border:1px solid #555;border-radius:4px;font-size:0.85rem;";
    strengthRangeRow.append(strengthRangeLabel, strengthRangeInput);
    container.append(strengthRangeRow);
    
    // Row 3: Trained Words (read-only)
    const trainedWordsRow = document.createElement("div");
    trainedWordsRow.style.cssText = "margin-bottom:10px;";
    const trainedWordsLabel = document.createElement("label");
    trainedWordsLabel.textContent = "Trained Words (from Civitai):";
    trainedWordsLabel.style.cssText = "display:block;font-size:0.8rem;color:#aaa;margin-bottom:4px;";
    const trainedWordsInput = document.createElement("textarea");
    trainedWordsInput.id = `lora-trained-words-${nodeId}`;
    trainedWordsInput.readOnly = true;
    trainedWordsInput.rows = 2;
    trainedWordsInput.value = "";
    trainedWordsInput.style.cssText = "width:100%;padding:6px;background:#1a1a1a;color:#aaa;border:1px solid #555;border-radius:4px;font-size:0.85rem;resize:vertical;";
    trainedWordsRow.append(trainedWordsLabel, trainedWordsInput);
    container.append(trainedWordsRow);
    
    // Row 4: Useful Words (editable)
    const usefulWordsRow = document.createElement("div");
    usefulWordsRow.style.cssText = "margin-bottom:10px;";
    const usefulWordsLabel = document.createElement("label");
    usefulWordsLabel.textContent = "Useful Words (editable, sent to prompt):";
    usefulWordsLabel.style.cssText = "display:block;font-size:0.8rem;color:#aaa;margin-bottom:4px;";
    const usefulWordsInput = document.createElement("textarea");
    usefulWordsInput.id = `lora-useful-words-${nodeId}`;
    usefulWordsInput.rows = 2;
    usefulWordsInput.placeholder = "Enter trigger words to use...";
    usefulWordsInput.style.cssText = "width:100%;padding:6px;background:#2a2a2a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.85rem;resize:vertical;";
    usefulWordsRow.append(usefulWordsLabel, usefulWordsInput);
    container.append(usefulWordsRow);
    
    // Row 5: Gallery
    const galleryRow = document.createElement("div");
    galleryRow.style.cssText = "margin-bottom:10px;";
    const galleryLabel = document.createElement("label");
    galleryLabel.textContent = "Gallery (click to view details):";
    galleryLabel.style.cssText = "display:block;font-size:0.8rem;color:#aaa;margin-bottom:4px;";
    const galleryContainer = document.createElement("div");
    galleryContainer.id = `lora-gallery-${nodeId}`;
    galleryContainer.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:8px;";
    galleryRow.append(galleryLabel, galleryContainer);
    container.append(galleryRow);
    
    // Row 6: Save Button
    const saveBtn = document.createElement("button");
    saveBtn.id = `lora-save-btn-${nodeId}`;
    saveBtn.textContent = "💾 Save to Cache";
    saveBtn.style.cssText = "width:100%;padding:8px;background:#2a5a3a;color:#fff;border:1px solid #4a8a5a;border-radius:4px;cursor:pointer;font-size:0.9rem;";
    
    container.append(saveBtn);
    
    const widget = node.addDOMWidget("lora_custom_ui", "custom", container, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => 50
    });
    
    // Store references
    widget.checkbox = checkbox;
    widget.select = select;
    widget.slider = slider;
    widget.strengthValue = strengthValue;
    widget.infoBtn = infoBtn;
    widget.strengthRange = strengthRangeInput;
    widget.trainedWords = trainedWordsInput;
    widget.usefulWords = usefulWordsInput;
    widget.gallery = galleryContainer;
    widget.saveBtn = saveBtn;
    
    // ==================== EVENT HANDLERS ====================
    
    // Checkbox
    checkbox.addEventListener("change", () => {
        sendValuesWithDebounce(nodeId, {
            lora_name: select.value,
            strength_model: parseFloat(slider.value),
            enabled: checkbox.checked,
            trigger_words: usefulWordsInput.value.split(",").map(w => w.trim()).filter(w => w)
        });
        node.setDirtyCanvas(true, true);
    });
    
    // Select
    select.addEventListener("change", async () => {
        const loraName = select.value;
        const infoBtn = widget.infoBtn;
        
        if (loraName === "None") {
            // Reset UI
            currentLoraInfo = null;
            currentLoraData = null;
            widget.strengthRange.value = "—";
            widget.trainedWords.value = "";
            widget.usefulWords.value = "";
            widget.gallery.innerHTML = "";
            infoBtn.style.background = "#666";
            infoBtn.title = "Fetch LoRA info from Civitai";
            sendValuesWithDebounce(nodeId, { lora_name: "None", strength_model: 1.0, enabled: true, trigger_words: [] });
            return;
        }
        
        // Load from cache or fetch from Civitai
        infoBtn.textContent = "⏳";
        infoBtn.disabled = true;
        
        let cacheData = await loadLoraFromCache(loraName);
        
        if (!cacheData) {
            // Fetch from Civitai
            console.log(`[${NODE_CONFIG.logPrefix}] Fetching from Civitai...`);
            cacheData = await fetchCivitaiLoraInfo(loraName);
            
            if (cacheData) {
                // Download images
                const downloadedImages = await downloadAndCacheImages(loraName, cacheData.images);
                cacheData.images = downloadedImages;
                
                // Save to cache
                await saveLoraToCache(loraName, cacheData);
            }
        }
        
        currentLoraData = cacheData;
        
        if (cacheData) {
            // Update UI with cached data
            currentLoraInfo = cacheData;
            widget.strengthRange.value = `${cacheData.strengthMin} - ${cacheData.strengthMax}`;
            widget.trainedWords.value = cacheData.trainedWords.join(", ");
            widget.usefulWords.value = cacheData.usefulTrainedWords.join(", ");
            
            // Build gallery
            console.log(`[${NODE_CONFIG.logPrefix}] Building gallery with ${cacheData.images?.length || 0} images`);
            buildGallery(nodeId, cacheData.images);
            
            // Set info button to blue (data exists)
            infoBtn.style.background = "#2a5a3a";
            infoBtn.title = "Refresh LoRA info from Civitai";
            
            // Send to Python
            sendValuesWithDebounce(nodeId, {
                lora_name: loraName,
                strength_model: parseFloat(slider.value),
                enabled: checkbox.checked,
                trigger_words: cacheData.usefulTrainedWords
            });
        } else {
            // No data found
            widget.strengthRange.value = "—";
            widget.trainedWords.value = "Not found on Civitai";
            widget.usefulWords.value = "";
            widget.gallery.innerHTML = "";
            infoBtn.style.background = "#666";
            infoBtn.title = "Fetch LoRA info from Civitai";
        }
        
        infoBtn.textContent = "ℹ️";
        infoBtn.disabled = false;
        
        node.setDirtyCanvas(true, true);
    });
    
    // Slider
    slider.addEventListener("input", () => {
        strengthValue.textContent = parseFloat(slider.value).toFixed(2);
        sendValuesWithDebounce(nodeId, {
            lora_name: select.value,
            strength_model: parseFloat(slider.value),
            enabled: checkbox.checked,
            trigger_words: widget.usefulWords.value.split(",").map(w => w.trim()).filter(w => w)
        });
        node.setDirtyCanvas(true, true);
    });
    
    // Info Button
    infoBtn.addEventListener("click", async () => {
        const loraName = select.value;
        if (loraName === "None") return;
        
        infoBtn.textContent = "⏳";
        infoBtn.disabled = true;
        
        // Fetch fresh data from Civitai
        const cacheData = await fetchCivitaiLoraInfo(loraName);
        
        if (cacheData) {
            // Download images
            const downloadedImages = await downloadAndCacheImages(loraName, cacheData.images);
            cacheData.images = downloadedImages;
            
            // Save to cache
            await saveLoraToCache(loraName, cacheData);
            
            // Update current data
            currentLoraData = cacheData;
            currentLoraInfo = cacheData;
            
            // Update UI
            widget.strengthRange.value = `${cacheData.strengthMin} - ${cacheData.strengthMax}`;
            widget.trainedWords.value = cacheData.trainedWords.join(", ");
            widget.usefulWords.value = cacheData.usefulTrainedWords.join(", ");
            buildGallery(nodeId, cacheData.images);
            
            // Set button to blue
            infoBtn.style.background = "#2a5a3a";
            infoBtn.title = "Refresh LoRA info from Civitai";
            
            // Send to Python
            sendValuesWithDebounce(nodeId, {
                lora_name: loraName,
                strength_model: parseFloat(slider.value),
                enabled: checkbox.checked,
                trigger_words: cacheData.usefulTrainedWords
            });
            
            alert(`✅ Loaded info for ${cacheData.name}\n\nBase Model: ${cacheData.baseModel}\nStrength: ${cacheData.strengthMin} - ${cacheData.strengthMax}\nImages: ${cacheData.images.length}`);
        } else {
            alert("❌ Could not fetch info from Civitai");
            infoBtn.style.background = "#666";
        }
        
        infoBtn.textContent = "ℹ️";
        infoBtn.disabled = false;
        node.setDirtyCanvas(true, true);
    });
    
    // Useful Words (send to Python when changed)
    usefulWordsInput.addEventListener("input", () => {
        sendValuesWithDebounce(nodeId, {
            lora_name: select.value,
            strength_model: parseFloat(slider.value),
            enabled: checkbox.checked,
            trigger_words: usefulWordsInput.value.split(",").map(w => w.trim()).filter(w => w)
        });
    });
    
    // Save Button
    saveBtn.addEventListener("click", async () => {
        if (!currentLoraData || select.value === "None") {
            alert("No LoRA selected or no data to save");
            return;
        }
        
        // Update cache data with user changes
        currentLoraData.usefulTrainedWords = widget.usefulWords.value.split(",").map(w => w.trim()).filter(w => w);
        
        // Save to cache
        const success = await saveLoraToCache(select.value, currentLoraData);
        
        if (success) {
            alert("✅ Saved to cache!");
        } else {
            alert("❌ Failed to save");
        }
    });
    
    return widget;
}

// ==================== GALLERY FUNCTION ====================

function buildGallery(nodeId, images) {
    const gallery = document.getElementById(`lora-gallery-${nodeId}`);
    if (!gallery) {
        console.error(`[${NODE_CONFIG.logPrefix}] Gallery element not found: lora-gallery-${nodeId}`);
        return;
    }
    
    gallery.innerHTML = "";
    
    if (!images || images.length === 0) {
        console.log(`[${NODE_CONFIG.logPrefix}] No images to display`);
        gallery.innerHTML = "<div style='color:#666;font-size:0.8rem;padding:20px;text-align:center;'>No images available</div>";
        return;
    }
    
    console.log(`[${NODE_CONFIG.logPrefix}] Rendering ${images.length} images in gallery`);
    
    for (const img of images) {
        // Определяем, видео это или картинка
        const isVideo = img.url && img.url.endsWith(".mp4");
        
        console.log(`[${NODE_CONFIG.logPrefix}] Processing image:`, {
            hasLocalFile: !!img.localFile,
            localFile: img.localFile,
            url: img.url,
            civitaiUrl: img.civitaiUrl,
            isVideo: isVideo
        });
        
        // Создаём контейнер для превью (поддержка видео)
        const thumbContainer = document.createElement("div");
        thumbContainer.style.cssText = "width:100%;height:100px;position:relative;border-radius:4px;cursor:pointer;border:2px solid #444;background:#333;overflow:hidden;";
        
        let thumbElement;  // <img> или <video>
        
        // Определяем источник
        let localSrc = "";
        if (img.localFile) {
            let relativePath = img.localFile;
            if (relativePath.startsWith("loras/")) {
                relativePath = relativePath.replace("loras/", "");
            }
            if (relativePath.startsWith("ComfyUI_KelaJit/")) {
                relativePath = relativePath.replace("ComfyUI_KelaJit/", "");
            }
            localSrc = `/kelajit/view?filename=${encodeURIComponent(relativePath)}`;
        }
        const proxySrc = img.url ? `/kelajit/civitai/download-image?url=${encodeURIComponent(img.url)}` : "";
        const finalSrc = localSrc || proxySrc;
            
        if (isVideo) {
            // Видео: тег <video> с muted/autoplay/loop для превьюшки
            thumbElement = document.createElement("video");
            thumbElement.muted = true;
            thumbElement.loop = true;
            thumbElement.playsInline = true;
            thumbElement.style.cssText = "width:100%;height:100px;object-fit:cover;";
            thumbElement.src = finalSrc;
            // Запускаем воспроизведение при наведении
            thumbElement.addEventListener("mouseenter", () => thumbElement.play());
            thumbElement.addEventListener("mouseleave", () => { thumbElement.pause(); thumbElement.currentTime = 0; });
            
            // Бадж "VIDEO" в углу
            const badge = document.createElement("div");
            badge.textContent = "🎬";
            badge.style.cssText = "position:absolute;top:2px;right:2px;font-size:0.7rem;background:rgba(0,0,0,0.7);color:#fff;padding:1px 4px;border-radius:3px;pointer-events:none;";
            thumbContainer.appendChild(badge);
        } else {
            // Картинка
            thumbElement = document.createElement("img");
            thumbElement.style.cssText = "width:100%;height:100px;object-fit:cover;";
            thumbElement.src = finalSrc;
        }
        
        // Error handling
        thumbElement.addEventListener("error", () => {
            console.error(`[${NODE_CONFIG.logPrefix}] Failed to load: ${finalSrc}`);
            thumbContainer.style.borderColor = "red";
        });
        
        thumbElement.title = `Click for details\n${img.civitaiUrl}`;
        
        thumbContainer.appendChild(thumbElement);
        
        thumbContainer.addEventListener("click", () => {
            const modal = getImageModal();
            // Для модалки определяем, видео это или нет
            const modalImgData = {
                ...img,
                isVideo: isVideo
            };
            let fullImageUrl = finalSrc;
            console.log(`[${NODE_CONFIG.logPrefix}] Modal showing: ${fullImageUrl}, isVideo: ${isVideo}`);
            modal.show(fullImageUrl, modalImgData);
        });
        
        gallery.appendChild(thumbContainer);
    }
}

// ==================== EXTENSION REGISTRATION ====================

console.log(`[${NODE_CONFIG.logPrefix}] Registering extension...`);

const existingExt = app.extensions.find(ext => ext.name === NODE_CONFIG.extName);
if (!existingExt) {
    app.registerExtension({
        name: NODE_CONFIG.extName,
        async beforeRegisterNodeDef(nodeType, nodeData, app) {
            if (nodeData.name !== NODE_ID) return;
            
            console.log(`[${NODE_CONFIG.logPrefix}] Registering handler for: ${NODE_ID}`);
            
            const origOnNodeCreated = nodeType.prototype.onNodeCreated;
            nodeType.prototype.onNodeCreated = async function() {
                const result = origOnNodeCreated?.apply(this, arguments);
                const node = this;
                
                console.log(`[${NODE_CONFIG.logPrefix}] Creating node:`, node.type);
                
                if (node.widgets && node.widgets.length > 0) {
                    node.widgets = node.widgets.filter(w => 
                        w.name === "model" || w.name === "clip"
                    );
                }
                
                const loras = await fetchLoras();
                console.log(`[${NODE_CONFIG.logPrefix}] Loaded ${loras.length} LoRAs`);
                
                const widget = createCustomUI(node, loras, node.id);
                console.log(`[${NODE_CONFIG.logPrefix}] Created custom UI widget`);
                
                if (widget.select && loras.length > 0) {
                    widget.select.innerHTML = '<option value="None">None</option>';
                    loras.forEach(lora => {
                        const option = document.createElement("option");
                        option.value = lora;
                        option.textContent = lora;
                        widget.select.appendChild(option);
                    });
                    console.log(`[${NODE_CONFIG.logPrefix}] Populated combo with ${loras.length} items`);
                }
                
                return result;
            };
        },
    });
    console.log(`[${NODE_CONFIG.logPrefix}] Extension registered successfully!`);
}
