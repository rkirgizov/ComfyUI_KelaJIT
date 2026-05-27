// KelaJit LoRA Extractor - Custom UI with Civitai Integration
// Restored version with proper structure

import { app } from "../../scripts/app.js";

console.log("[LoraExtractor] === SCRIPT START ===");
console.log("[LoraExtractor] Script loaded!");

const NODE_CONFIG = {
    logPrefix: "LoraExtractor",
    extName: "KelaJit_LoraExtractor",
    loraDirNames: ["loras"],
    defaultStrengthMin: 0.9,
    defaultStrengthMax: 1.5
};

const NODE_ID = "KelaJit_LoraExtractor";

console.log(`[LoraExtractor] NODE_ID: ${NODE_ID}`);
console.log(`[LoraExtractor] NODE_CONFIG:`, NODE_CONFIG);

// ==================== UTILITY FUNCTIONS ====================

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
        console.error(`[${NODE_CONFIG.logPrefix}] Error fetching LoRAs:`, e);
        return [];
    }
}

// ==================== CACHE API FUNCTIONS ====================

let isDownloading = false;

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

async function downloadAndCacheImages(loraName, images) {
    try {
        if (isDownloading) {
            console.log(`[${NODE_CONFIG.logPrefix}] Download already in progress, skipping...`);
            return [];
        }
        
        isDownloading = true;
        console.log(`[${NODE_CONFIG.logPrefix}] Downloading ${images.length} images for ${loraName}`);
        
        const downloadedImages = [];
        let successCount = 0;
        let failCount = 0;
        
        for (const img of images) {
            try {
                // Проверяем есть ли уже localFile
                if (img.localFile) {
                    console.log(`[${NODE_CONFIG.logPrefix}] Image already cached: ${img.localFile}`);
                    downloadedImages.push(img);
                    successCount++;
                    continue;
                }
                
                const downloadUrl = `/kelajit/civitai/download-image?url=${encodeURIComponent(img.url)}`;
                const imgResp = await fetch(downloadUrl);
                
                if (!imgResp.ok) {
                    console.warn(`[${NODE_CONFIG.logPrefix}] Failed to download image: ${imgResp.status}`);
                    failCount++;
                    continue;
                }
                
                const blob = await imgResp.blob();
                
                // Определяем расширение по Content-Type
                const contentType = blob.type;
                let ext = ".png";
                if (contentType === "video/mp4") ext = ".mp4";
                else if (contentType === "image/jpeg") ext = ".jpg";
                else if (contentType === "image/webp") ext = ".webp";
                else if (contentType === "image/png") ext = ".png";
                else if (contentType === "image/gif") ext = ".gif";
                
                const imageName = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}${ext}`;
                console.log(`[${NODE_CONFIG.logPrefix}] Saving as ${imageName} (type: ${contentType})`);
                
                const localFilename = await saveLoraImage(loraName, blob, imageName);
                if (localFilename) {
                    const relativePath = `${loraName}/${localFilename}`;
                    downloadedImages.push({
                        ...img,
                        localFile: relativePath
                    });
                    successCount++;
                } else {
                    failCount++;
                }
            } catch (e) {
                console.warn(`[${NODE_CONFIG.logPrefix}] Error downloading image:`, e.message);
                failCount++;
            }
        }
        
        isDownloading = false;
        console.log(`[${NODE_CONFIG.logPrefix}] Downloaded ${successCount}/${images.length} images, ${failCount} failed`);
        return downloadedImages;
    } catch (e) {
        isDownloading = false;
        console.error(`[${NODE_CONFIG.logPrefix}] Error downloading images:`, e.message);
        return [];
    }
}

async function loadLoraFromCache(loraName) {
    try {
        const url = `/kelajit/lora-cache/load?name=${encodeURIComponent(loraName)}`;
        console.log(`[${NODE_CONFIG.logPrefix}] Loading cache from: ${url}`);
        const response = await fetch(url, { cache: "no-store" });
        console.log(`[${NODE_CONFIG.logPrefix}] Cache response status: ${response.status}`);
        
        if (!response.ok) {
            console.warn(`[${NODE_CONFIG.logPrefix}] Cache load failed with status: ${response.status}`);
            return null;
        }
        
        const data = await response.json();
        console.log(`[${NODE_CONFIG.logPrefix}] Cache data received:`, {
            success: data.success,
            hasData: !!data.data,
            keys: data.data ? Object.keys(data.data) : []
        });
        
        if (data.success && data.data) {
            console.log(`[${NODE_CONFIG.logPrefix}] ✓ Loaded cache for ${loraName}`);
            return data.data;
        }
        
        console.log(`[${NODE_CONFIG.logPrefix}] Cache load returned no data for ${loraName}`);
        return null;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error loading cache for ${loraName}:`, e.message);
        console.error(`[${NODE_CONFIG.logPrefix}] Stack:`, e.stack);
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

async function updateCivitaiCache(loraName) {
    try {
        console.log(`[${NODE_CONFIG.logPrefix}] Updating Civitai cache for: ${loraName}`);
        const response = await fetch("/kelajit/civitai/update-cache", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lora_name: loraName })
        });
        
        if (!response.ok) {
            console.error(`[${NODE_CONFIG.logPrefix}] Civitai API error: ${response.status}`);
            return null;
        }
        
        const result = await response.json();
        if (result.success && result.data) {
            console.log(`[${NODE_CONFIG.logPrefix}] ✓ Updated cache for ${loraName}`);
            return result.data;
        }
        
        console.error(`[${NODE_CONFIG.logPrefix}] Update failed:`, result.error);
        return null;
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Error updating cache:`, e.message);
        return null;
    }
}
        
// ==================== CACHE FUNCTIONS ====================

async function autoUpdateCache(availableLoras) {
    console.log(`[${NODE_CONFIG.logPrefix}] Checking cache for ${availableLoras.length} LoRAs...`);
    
    const needsUpdate = [];
    for (const loraName of availableLoras) {
        const cachedData = await loadLoraFromCache(loraName);
        if (!cachedData || !cachedData.baseModel || cachedData.baseModel === "Unknown") {
            needsUpdate.push(loraName);
        }
    }
    
    console.log(`[${NODE_CONFIG.logPrefix}] Need update: ${needsUpdate.length} LoRAs:`, needsUpdate);
    
    if (needsUpdate.length === 0) {
        console.log(`[${NODE_CONFIG.logPrefix}] All caches are fresh!`);
        return { updated: [], failed: [], skipped: availableLoras };
    }
    
    console.log(`[${NODE_CONFIG.logPrefix}] Sending batch update request...`);
    try {
        const response = await fetch("/kelajit/civitai/batch-cache", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ loras: needsUpdate, force_download: true })
        });
        
        console.log(`[${NODE_CONFIG.logPrefix}] Batch response status: ${response.status}`);
        const result = await response.json();
        console.log(`[${NODE_CONFIG.logPrefix}] Batch response data:`, result);
        
        if (result.success) {
            console.log(`[${NODE_CONFIG.logPrefix}] Batch update complete:`, result.results);
            return result.results;
        } else {
            console.error(`[${NODE_CONFIG.logPrefix}] Batch update failed:`, result.error);
            return { updated: [], failed: needsUpdate, skipped: [] };
        }
    } catch (e) {
        console.error(`[${NODE_CONFIG.logPrefix}] Batch update exception:`, e);
        return { updated: [], failed: needsUpdate, skipped: [] };
    }
}
        
// Global index of LoRA metadata
const loraIndex = new Map();

async function buildLoraIndex(availableLoras) {
    console.log(`[${NODE_CONFIG.logPrefix}] === START Building LoRA index ===`);
    console.log(`[${NODE_CONFIG.logPrefix}] Available LoRAs: ${availableLoras.length}`);
    
    let successCount = 0;
    let failedCount = 0;
    const baseModels = new Set();
    let nsfwCount = 0;
    
    for (const loraName of availableLoras) {
            const cachedData = await loadLoraFromCache(loraName);
            if (cachedData) {
                loraIndex.set(loraName, {
                    baseModel: cachedData.baseModel || "Unknown",
                    nsfwLevel: cachedData.nsfwLevel || 0,
                    tags: cachedData.tags || [],
                    downloadCount: cachedData.downloadCount || 0,
                    thumbsUpCount: cachedData.thumbsUpCount || 0,
                    triggers: cachedData.triggers || cachedData.trainedWords || []
                });
            baseModels.add(cachedData.baseModel);
            if ((cachedData.nsfwLevel || 0) > 3) nsfwCount++;
            successCount++;
        } else {
            loraIndex.set(loraName, {
                baseModel: "Unknown",
                nsfwLevel: 0,
                tags: [],
                downloadCount: 0,
                thumbsUpCount: 0,
                triggers: []
            });
            failedCount++;
        }
    }
        
    console.log(`[${NODE_CONFIG.logPrefix}] === INDEX COMPLETE ===`);
    console.log(`[${NODE_CONFIG.logPrefix}] Indexed: ${availableLoras.length} LoRAs`);
    console.log(`[${NODE_CONFIG.logPrefix}] Success: ${successCount}, Failed: ${failedCount}`);
    console.log(`[${NODE_CONFIG.logPrefix}] Base models: [${Array.from(baseModels).join(", ")}]`);
    console.log(`[${NODE_CONFIG.logPrefix}] NSFW (>3): ${nsfwCount}`);
    
    return Array.from(baseModels);
}

// ==================== MODAL FOR IMAGE PREVIEW ====================

function createImageModal() {
    const modal = document.createElement("div");
    modal.id = "kelajit-lora-modal";
    modal.style.cssText = "display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.9);z-index:9999;align-items:center;justify-content:center;";
    
    const content = document.createElement("div");
    content.style.cssText = "display:flex;gap:20px;max-width:90%;max-height:90%;background:#222;padding:20px;border-radius:8px;position:relative;overflow:auto;";
    
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "✕";
    closeBtn.style.cssText = "position:absolute;top:10px;right:10px;background:#444;color:#fff;border:none;padding:8px 12px;border-radius:4px;cursor:pointer;font-size:1.2rem;z-index:10;";
    closeBtn.addEventListener("click", () => { modal.style.display = "none"; });
    
    // Left side: Image or Video
    const imageContainer = document.createElement("div");
    imageContainer.style.cssText = "flex:0 0 auto;display:flex;flex-direction:column;align-items:center;";
    
    const mediaWrapper = document.createElement("div");
    mediaWrapper.style.cssText = "max-width:500px;max-height:80vh;";
    imageContainer.appendChild(mediaWrapper);
    
    // Right side: Info
    const infoContainer = document.createElement("div");
    infoContainer.style.cssText = "flex:1;display:flex;flex-direction:column;gap:8px;min-width:500px;";
    
    const infoDiv = document.createElement("div");
    infoDiv.style.cssText = "color:#ddd;font-size:0.9rem;line-height:1.5;white-space:pre-wrap;overflow:auto;";
    
    const promptDiv = document.createElement("div");
    promptDiv.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    
    modal.addEventListener("click", (e) => {
        if (e.target === modal) {
            modal.style.display = "none";
        }
    });
    
    content.appendChild(closeBtn);
    content.appendChild(imageContainer);
    content.appendChild(infoContainer);
    modal.appendChild(content);
    
    document.body.appendChild(modal);
    
    return {
        show: (imageUrl, imageData) => {
            console.log(`[${NODE_CONFIG.logPrefix}] Modal showing image:`, {
                url: imageUrl,
                hasLocalFile: !!imageData.localFile,
                localFile: imageData.localFile
            });
            
            // Используем imageUrl напрямую (уже локальный путь)
            const modalImageUrl = imageUrl;
            const isVideo = imageData.url && imageData.url.endsWith(".mp4");
            
            console.log(`[${NODE_CONFIG.logPrefix}] Modal media src: ${modalImageUrl}, isVideo: ${isVideo}`);
            
            // Очищаем старый контент
            mediaWrapper.innerHTML = "";
            infoContainer.innerHTML = "";
            
            // Создаем элементы
            const infoDiv = document.createElement("div");
            infoDiv.style.cssText = "color:#ddd;font-size:0.9rem;line-height:1.5;white-space:pre-wrap;overflow:auto;";
            
            const promptDiv = document.createElement("div");
            promptDiv.style.cssText = "display:flex;flex-direction:column;gap:8px;";
            
            if (isVideo) {
                const video = document.createElement("video");
                video.controls = true;
                video.autoplay = true;
                video.loop = true;
                video.style.cssText = "max-width:500px;max-height:80vh;display:block;border-radius:4px;";
                video.src = modalImageUrl;
                mediaWrapper.appendChild(video);
            } else {
                const img = document.createElement("img");
                img.style.cssText = "max-width:500px;max-height:80vh;display:block;border-radius:4px;";
                img.src = modalImageUrl;
                mediaWrapper.appendChild(img);
            }
            
            // Build info text
            let infoText = "";
            if (imageData.name) infoText += `**${imageData.name}**\n\n`;
            if (imageData.baseModel) infoText += `LoRA Base Model: *${imageData.baseModel}*\n`;
            if (imageData.model) infoText += `Generation Model: *${imageData.model}*\n`;
            if (imageData.width && imageData.height) infoText += `Size: ${imageData.width}x${imageData.height}\n`;
            if (imageData.seed) infoText += `Seed: ${imageData.seed}\n`;
            if (imageData.steps) infoText += `Steps: ${imageData.steps}\n`;
            if (imageData.cfg) infoText += `CFG: ${imageData.cfg}\n`;
            if (imageData.sampler) infoText += `Sampler: ${imageData.sampler}\n`;
            
            infoDiv.textContent = infoText || "No info available";
            
            // Civitai links
            const civitaiImgLink = document.createElement("div");
            civitaiImgLink.style.cssText = "display:none;display:flex;gap:12px;align-items:center;";
            
            if (imageData.url) {
                const imageIdMatch = imageData.url.match(/\/(\d+)\.(jpeg|jpg|png|webp|mp4)(\?|$)/);
                
                if (imageIdMatch) {
                    const imageId = imageIdMatch[1];
                    
                    const civitaiPageLink = document.createElement("a");
                    civitaiPageLink.href = `https://civitai.com/images/${imageId}`;
                    civitaiPageLink.target = "_blank";
                    civitaiPageLink.textContent = "🖼️ Open image on Civitai";
                    civitaiPageLink.style.cssText = "color:#4a9eff;text-decoration:none;font-weight:bold;";
                    civitaiImgLink.appendChild(civitaiPageLink);
                    
                    const sep = document.createElement("span");
                    sep.textContent = " | ";
                    sep.style.cssText = "color:#666;";
                    civitaiImgLink.appendChild(sep);
                    
                    const origLink = document.createElement("a");
                    origLink.href = imageData.url;
                    origLink.target = "_blank";
                    origLink.textContent = "original image";
                    origLink.style.cssText = "color:#4a9eff;text-decoration:none;font-weight:bold;";
                    civitaiImgLink.appendChild(origLink);
                }
            }
            
            if (civitaiImgLink.firstChild) {
                civitaiImgLink.style.display = "flex";
            }
            
            // Add all elements
            infoContainer.appendChild(civitaiImgLink);
            infoContainer.appendChild(infoDiv);
            
            // Prompts
            let promptHtml = "";
            if (imageData.positive) {
                promptHtml += `<div style="margin-bottom:4px;"><strong>Positive Prompt:</strong></div><textarea readonly style="width:500px;padding:8px;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:4px;font-size:0.85rem;min-height:100px;resize:vertical;overflow-y:auto;margin-bottom:12px;" rows="6">${imageData.positive}</textarea>`;
            }
            if (imageData.negative) {
                promptHtml += `<div style="margin-bottom:4px;"><strong>Negative Prompt:</strong></div><textarea readonly style="width:500px;padding:8px;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:4px;font-size:0.85rem;min-height:80px;resize:vertical;overflow-y:auto;margin-bottom:12px;" rows="5">${imageData.negative}</textarea>`;
            }
            promptDiv.innerHTML = promptHtml;
            infoContainer.appendChild(promptDiv);
            
            modal.style.display = "flex";
        }
    };
}
        
let imageModal = null;
function getImageModal() {
    if (!imageModal) {
        imageModal = createImageModal();
    }
    return imageModal;
}
        
// ==================== UTILITY FUNCTIONS ====================

function sendLorasWithDebounce(nodeId, lorasList) {
    if (window.kdjLoraDebounceTimer) {
        clearTimeout(window.kdjLoraDebounceTimer);
    }
    window.kdjLoraDebounceTimer = setTimeout(async () => {
        const filteredLoras = lorasList.filter(lora => {
            const isSelected = lora.lora_name && lora.lora_name !== "None";
            const isEnabled = lora.enabled !== false;
            return isSelected && isEnabled;
        });
        
        console.log(`[${NODE_CONFIG.logPrefix}] Sending to Python:`, JSON.stringify(filteredLoras, null, 2));
        
        try {
            await fetch("/kelajit/loraloader/update", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ 
                    node_id: nodeId,
                    loras: filteredLoras
                })
            });
            console.log(`[${NODE_CONFIG.logPrefix}] Sent successfully`);
        } catch (e) {
            console.error(`[${NODE_CONFIG.logPrefix}] Failed to send:`, e);
        }
    }, 100);
}
        
// ==================== CONTEXT MENU FOR IMAGES ====================

function createContextMenu() {
    const menu = document.createElement("div");
    menu.id = "kelajit-context-menu";
    menu.style.cssText = "display:none;position:absolute;z-index:10000;background:#2a2a2a;border:1px solid #444;border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.5);min-width:200px;";
    
    document.body.appendChild(menu);
    
    // Скрываем меню при клике вне его
    document.addEventListener("click", (e) => {
        if (!menu.contains(e.target)) {
            menu.style.display = "none";
        }
    });
    
    return {
        show: (x, y, imageData) => {
            menu.innerHTML = "";
            
            const items = [];
            
            if (imageData.seed) {
                items.push({ label: `🔢 Seed: ${imageData.seed}`, value: imageData.seed, type: "seed" });
            }
            if (imageData.steps) {
                items.push({ label: `📊 Steps: ${imageData.steps}`, value: imageData.steps, type: "steps" });
            }
            if (imageData.cfg) {
                items.push({ label: `📈 CFG: ${imageData.cfg}`, value: imageData.cfg, type: "cfg" });
            }
            if (imageData.sampler) {
                items.push({ label: `🎲 Sampler: ${imageData.sampler}`, value: imageData.sampler, type: "sampler" });
            }
            if (imageData.positive) {
                items.push({ label: "📝 Positive Prompt", value: imageData.positive, type: "positive" });
            }
            if (imageData.negative) {
                items.push({ label: "🚫 Negative Prompt", value: imageData.negative, type: "negative" });
            }
            
            if (items.length === 0) {
                const empty = document.createElement("div");
                empty.textContent = "No data available";
                empty.style.cssText = "padding:10px;color:#666;font-size:0.8rem;";
                menu.appendChild(empty);
            } else {
                items.forEach((item, idx) => {
                    const div = document.createElement("div");
                    div.textContent = item.label;
                    div.style.cssText = "padding:8px 12px;color:#ddd;font-size:0.8rem;cursor:pointer;";
                    
                    div.addEventListener("mouseenter", () => {
                        div.style.background = "#3a5a7a";
                    });
                    
                    div.addEventListener("mouseleave", () => {
                        div.style.background = "";
                    });
                    
                    div.addEventListener("click", async () => {
                        // Копируем в буфер обмена
                        try {
                            await navigator.clipboard.writeText(item.value);
                            console.log(`[CONTEXT MENU] Copied ${item.type} to clipboard`);
                        } catch (e) {
                            console.error(`[CONTEXT MENU] Failed to copy:`, e);
                            alert(`Failed to copy: ${item.type}`);
                        }
                        menu.style.display = "none";
                    });
                    
                    if (idx > 0) {
                        const separator = document.createElement("div");
                        separator.style.cssText = "border-top:1px solid #444;margin:4px 0;";
                        menu.appendChild(separator);
                    }
                    
                    menu.appendChild(div);
                });
            }
            
            menu.style.left = `${x}px`;
            menu.style.top = `${y}px`;
            menu.style.display = "block";
        }
    };
}

let contextMenu = null;
function getContextMenuItem() {
    if (!contextMenu) {
        contextMenu = createContextMenu();
    }
    return contextMenu;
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
        const isVideo = img.url && img.url.endsWith(".mp4");
        
        const thumbContainer = document.createElement("div");
        thumbContainer.style.cssText = "flex:0 0 auto;width:100px;height:100px;position:relative;border-radius:3px;cursor:pointer;background:#333;overflow:hidden;border:2px solid #444;";
        
        let thumbElement;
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
            thumbElement = document.createElement("video");
            thumbElement.muted = true;
            thumbElement.loop = true;
            thumbElement.playsInline = true;
            thumbElement.style.cssText = "width:100%;height:100px;object-fit:cover;";
            thumbElement.src = finalSrc;
            thumbElement.addEventListener("mouseenter", () => thumbElement.play());
            thumbElement.addEventListener("mouseleave", () => { thumbElement.pause(); thumbElement.currentTime = 0; });
            
            const badge = document.createElement("div");
            badge.textContent = "🎬";
            badge.style.cssText = "position:absolute;top:2px;right:2px;font-size:0.7rem;background:rgba(0,0,0,0.7);color:#fff;padding:1px 4px;border-radius:3px;pointer-events:none;";
            thumbContainer.appendChild(badge);
        } else {
            thumbElement = document.createElement("img");
            thumbElement.style.cssText = "width:100%;height:100px;object-fit:cover;";
            thumbElement.src = finalSrc;
        }
        
        thumbElement.addEventListener("error", () => {
            console.error(`[${NODE_CONFIG.logPrefix}] Load error:`, finalSrc);
            thumbContainer.style.borderColor = "red";
        });
        
        thumbElement.title = `Click for details\n${img.civitaiUrl || img.url}`;
        
        thumbContainer.appendChild(thumbElement);
        
                    thumbContainer.addEventListener("click", () => {
                        const modal = getImageModal();
                        const openUrl = img.url || `/kelajit/view?filename=${encodeURIComponent(img.localFile || "")}`;
                        
                        const modalImgData = {
                            ...img,
                            civitaiUrl: img.civitaiUrl || null
                        };
                        
                        console.log(`[${NODE_CONFIG.logPrefix}] Opening modal with image:`, {
                            url: openUrl,
                            civitaiUrl: modalImgData.civitaiUrl,
                            isVideo: isVideo
                        });
                        modal.show(openUrl, modalImgData);
                    });
                    
        gallery.appendChild(thumbContainer);
    }
}

// ==================== MAIN UI CREATION ====================

async function createCustomUI(node, availableLoras, nodeId) {
    console.log(`[${NODE_CONFIG.logPrefix}] createCustomUI called for node ${nodeId}`);
    
    // Добавляем стили для плитки
    const style = document.createElement("style");
    style.textContent = `
        .lora-tile:hover { border-color: #666; }
        .lora-tile button:hover { opacity: 0.8; }
        .lora-tile select:focus, .lora-tile textarea:focus { outline: 1px solid #4a9eff; }
        .lora-tile-details { display: none; margin-top: 10px; padding-top: 10px; border-top: 1px solid #444; }
        .lora-tile.expanded .lora-tile-details { display: block; }
        .selected-lora { background: #3a5a7a !important; }
    `;
    
    const container = document.createElement("div");
    container.style.cssText = "width:100%;background:#222;border:1px solid #444;border-radius:6px;padding:10px;margin:5px 0;font-family:Arial,sans-serif;";
    container.appendChild(style);
    
    // Title with cache status
    const title = document.createElement("div");
    title.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;border-bottom:1px solid #444;padding-bottom:5px;";
    
    const titleText = document.createElement("div");
    titleText.textContent = "LoRA Manager";
    titleText.style.cssText = "font-size:0.95rem;font-weight:bold;color:#ddd;";
    
    const cacheStatus = document.createElement("div");
    cacheStatus.id = `lora-cache-status-${nodeId}`;
    cacheStatus.style.cssText = "font-size:0.75rem;color:#888;";
    cacheStatus.textContent = "Loading...";
    
    title.append(titleText, cacheStatus);
    container.appendChild(title);
    console.log(`[${NODE_CONFIG.logPrefix}] Title created`);
    
    const lorasList = [];
    const nextLoraIdRef = { value: 0 };
    console.log(`[${NODE_CONFIG.logPrefix}] Local state initialized`);
    
    // ==================== FILTERS ROW ====================
    const filtersRow = document.createElement("div");
    filtersRow.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;";
    
    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.id = `lora-search-${nodeId}`;
    searchInput.placeholder = "🔍 Search...";
    searchInput.style.cssText = "flex:1;min-width:150px;padding:6px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.9rem;";
    
    const sortBySelect = document.createElement("select");
    sortBySelect.id = `lora-sort-${nodeId}`;
    sortBySelect.style.cssText = "padding:6px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.9rem;min-width:130px;";
    sortBySelect.innerHTML = `
        <option value="name">Name A-Z</option>
        <option value="downloads">Most Downloads</option>
        <option value="likes">Most Liked</option>
        <option value="newest">Newest First</option>
    `;
    
    const baseModelSelect = document.createElement("select");
    baseModelSelect.id = `lora-baseModel-filter-${nodeId}`;
    baseModelSelect.style.cssText = "padding:6px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.9rem;min-width:120px;";
    baseModelSelect.innerHTML = `<option value="">Any Model</option>`;
    
    const nsfwSelect = document.createElement("select");
    nsfwSelect.id = `lora-nsfw-${nodeId}`;
    nsfwSelect.style.cssText = "padding:6px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.9rem;min-width:120px;";
    nsfwSelect.innerHTML = `
        <option value="all">Any Safe</option>
        <option value="sfw">SFW Only</option>
        <option value="nsfw">NSFW Only</option>
    `;
    
    const clearFiltersBtn = document.createElement("button");
    clearFiltersBtn.id = `lora-clear-filters-${nodeId}`;
    clearFiltersBtn.textContent = "Clear";
    clearFiltersBtn.style.cssText = "padding:6px 10px;background:#444;color:#ddd;border:1px solid #555;border-radius:4px;cursor:pointer;font-size:0.85rem;";
    
    const refreshCacheBtn = document.createElement("button");
    refreshCacheBtn.id = `lora-refresh-cache-${nodeId}`;
    refreshCacheBtn.textContent = "🔄 Refresh";
    refreshCacheBtn.style.cssText = "padding:6px 10px;background:#2a5a7a;color:#fff;border:1px solid #4a7a9a;border-radius:4px;cursor:pointer;font-size:0.85rem;";
    refreshCacheBtn.title = "Refresh LoRA list and cache";
    
    filtersRow.append(searchInput, sortBySelect, baseModelSelect, nsfwSelect, clearFiltersBtn, refreshCacheBtn);
    container.append(filtersRow);
    
    // Tags filter row
    const tagsFilterRow = document.createElement("div");
    tagsFilterRow.id = `lora-tags-filter-row-${nodeId}`;
    tagsFilterRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:10px;width:100%;";
    
    const toggleTagsBtn = document.createElement("button");
    toggleTagsBtn.id = `lora-toggle-tags-${nodeId}`;
    toggleTagsBtn.textContent = "🏷️ Tags";
    toggleTagsBtn.style.cssText = "padding:6px 10px;background:#2a4a7a;color:#ddd;border:1px solid #4a6a9a;border-radius:4px;cursor:pointer;font-size:0.85rem;";
    
    toggleTagsBtn.addEventListener("click", () => {
        const isVisible = tagContainer.style.display !== "none";
        tagContainer.style.display = isVisible ? "none" : "block";
    });
    
    const selectedTagsContainer = document.createElement("div");
    selectedTagsContainer.id = `lora-selected-tags-${nodeId}`;
    selectedTagsContainer.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;flex:1;min-height:24px;";
    
    tagsFilterRow.append(toggleTagsBtn, selectedTagsContainer);
    container.append(tagsFilterRow);
    
    const tagContainer = document.createElement("div");
    tagContainer.id = `lora-tag-filter-${nodeId}`;
    tagContainer.style.cssText = "display:none;flex-wrap:wrap;gap:4px;width:100%;margin-top:8px;padding:8px;background:#1a1a1a;border-radius:4px;flex-direction:row;max-height:250px;overflow-y:auto;";
    container.appendChild(tagContainer);
    
    // ==================== MAIN CONTENT - TWO COLUMNS ====================
    const mainContent = document.createElement("div");
    mainContent.style.cssText = "display:flex;gap:10px;flex:0 0 auto;min-width:1120px;";
    
    const leftColumn = document.createElement("div");
    leftColumn.style.cssText = "flex:0 0 300px;min-width:300px;max-width:300px;";
    
    // Убираем кнопку Add Selected - будем использовать двойной клик
    
    // // Заголовок левой колонки
    // const leftTitle = document.createElement("div");
    // leftTitle.textContent = "Available LoRAs";
    // leftTitle.style.cssText = "font-size:0.8rem;font-weight:bold;color:#ddd;margin-bottom:5px;";
    // leftColumn.appendChild(leftTitle);

    // Заголовок левой колонки с счётчиком
    const leftTitleRow = document.createElement("div");
    leftTitleRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;";

    const leftTitle = document.createElement("div");
    leftTitle.textContent = "Available LoRAs";
    leftTitle.style.cssText = "font-size:0.85rem;font-weight:bold;color:#ddd;";

    const loraCount = document.createElement("div");
    loraCount.id = `lora-count-${nodeId}`;
    loraCount.style.cssText = "font-size:0.8rem;color:#aaa;";
    loraCount.textContent = "(0)";

    leftTitleRow.append(leftTitle, loraCount);
    leftColumn.appendChild(leftTitleRow);

    // Список доступных LoRA (scrollable) - фиксированный размер 300x600
    const availableLorasList = document.createElement("div");
    availableLorasList.id = `available-loras-list-${nodeId}`;
    availableLorasList.style.cssText = "width:300px;height:600px;overflow-y:auto;display:block;background:#1a1a1a;border:1px solid #444;border-radius:4px;padding:5px;pointer-events:auto;user-select:none;";
    leftColumn.appendChild(availableLorasList);
    
    const rightColumn = document.createElement("div");
    rightColumn.style.cssText = "flex:0 0 800px;min-width:800px;max-width:800px;";
    
    const rightTitle = document.createElement("div");
    rightTitle.textContent = "Selected LoRAs";
    rightTitle.style.cssText = "font-size:0.85rem;font-weight:bold;color:#ddd;margin-bottom:5px;";
    rightColumn.appendChild(rightTitle);
    
    const lorasContainer = document.createElement("div");
    lorasContainer.id = `loras-container-${nodeId}`;
    lorasContainer.style.cssText = "display:flex;flex-direction:column;gap:8px;flex:0 0 auto;width:800px;height:600px;overflow-y:auto;overflow-x:hidden;border:1px dashed #555;border-radius:6px;padding:10px;";
    rightColumn.appendChild(lorasContainer);
    
    // ГЛОБАЛЬНЫЙ перехватчик wheel на document с capture phase - ПОСЛЕ создания контейнеров
    document.addEventListener("wheel", (e) => {
        if (availableLorasList && availableLorasList.contains(e.target)) {
            console.log(`[${NODE_CONFIG.logPrefix}] Blocking global wheel for loras list!`);
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            availableLorasList.scrollTop += e.deltaY;
        }
        if (lorasContainer && lorasContainer.contains(e.target)) {
            console.log(`[${NODE_CONFIG.logPrefix}] Blocking global wheel for loras tiles!`);
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            lorasContainer.scrollTop += e.deltaY;
        }
        if (tagContainer && tagContainer.contains(e.target)) {
            console.log(`[${NODE_CONFIG.logPrefix}] Blocking global wheel for tags!`);
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            tagContainer.scrollTop += e.deltaY;
        }
    }, { capture: true, passive: false });
    
    mainContent.append(leftColumn, rightColumn);
    container.append(mainContent);
    console.log(`[${NODE_CONFIG.logPrefix}] Two-column layout created`);
    
    const widget = node.addDOMWidget("lora_extractor_ui", "custom", container, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => 900
    });
    console.log(`[${NODE_CONFIG.logPrefix}] DOMWidget added`);
    
    widget.lorasContainer = lorasContainer;
    widget.availableLorasList = availableLorasList;
    widget.searchInput = searchInput;
    widget.tagContainer = tagContainer;
    widget.selectedTagsContainer = selectedTagsContainer;
    widget.toggleTagsBtn = toggleTagsBtn;
    widget.sortBySelect = sortBySelect;
    widget.baseModelSelect = baseModelSelect;
    widget.nsfwSelect = nsfwSelect;
    widget.clearFiltersBtn = clearFiltersBtn;
    widget.refreshCacheBtn = refreshCacheBtn;
    widget.availableLoras = availableLoras;
    widget.cacheStatus = cacheStatus;
    
    console.log(`[${NODE_CONFIG.logPrefix}] No initial tiles - user will add`);
    
    // Отправляем пустой массив при создании ноды (сброс предыдущего состояния)
    sendLorasWithDebounce(nodeId, []);
    console.log(`[${NODE_CONFIG.logPrefix}] Sent empty loras list to reset state`);
    
    // Двойной клик для добавления LoRA
    availableLorasList.addEventListener("dblclick", async (e) => {
        const div = e.target.closest("div.available-lora-item");
        if (!div) return;
        
        const loraName = div.textContent;
        const loraId = nextLoraIdRef.value++;
        
        const tile = await createLoraTile(loraName, loraId);
        lorasContainer.appendChild(tile);
        
        sendLorasWithDebounce(nodeId, lorasList);
        node.setDirtyCanvas(true, true);
        console.log(`[${NODE_CONFIG.logPrefix}] Added LoRA: ${loraName}`);
        
        // Перерисовать список доступных LoRA чтобы убрать добавленную
        renderAvailableLorasList();
    });

    
    // ==================== FILTER FUNCTIONS ====================
    
    function getFilteredLoras(currentAvailableLoras) {
        const searchText = searchInput.value.toLowerCase().trim();
        const selectedBaseModel = baseModelSelect.value;
        const nsfwFilter = nsfwSelect.value;
        const sortBy = sortBySelect.value;
        const selectedTags = Array.from(tagContainer.querySelectorAll("input[type='checkbox']:checked")).map(cb => cb.value);
        
        // Получаем список уже выбранных LoRA
        const selectedLoras = new Set(lorasList.map(l => l.lora_name).filter(n => n && n !== "None"));
        
        // Если не передан список, используем доступный из замыкания
        const lorasToFilter = currentAvailableLoras || availableLoras;
        
        console.log(`[${NODE_CONFIG.logPrefix}] === FILTER CHECK ===`);
        console.log(`[${NODE_CONFIG.logPrefix}] Search: "${searchText}", BaseModel: "${selectedBaseModel}", NSFW: ${nsfwFilter}, Tags: [${selectedTags.join(", ")}], Sort: ${sortBy}`);
        console.log(`[${NODE_CONFIG.logPrefix}] Filtering from ${lorasToFilter.length} LoRAs, Selected LoRAs:`, Array.from(selectedLoras));
        
        let filtered = lorasToFilter.filter(loraName => {
            // Пропускаем уже выбранные
            if (selectedLoras.has(loraName)) {
                return false;
            }
            
            const meta = loraIndex.get(loraName) || {};
            const nsfwLevel = meta.nsfwLevel || 0;
            
            if (searchText && !loraName.toLowerCase().includes(searchText)) return false;
            if (selectedBaseModel && meta.baseModel !== selectedBaseModel) return false;
            
            const isNsfw = nsfwLevel > 3;
            if (nsfwFilter === "sfw" && isNsfw) return false;
            if (nsfwFilter === "nsfw" && !isNsfw) return false;
            
            if (selectedTags.length > 0) {
                if (!meta.tags || meta.tags.length === 0) return false;
                const tagsLower = meta.tags.map(t => t.toLowerCase());
                const hasAllTags = selectedTags.every(tag => tagsLower.includes(tag.toLowerCase()));
                if (!hasAllTags) return false;
            }
            
            return true;
        });
        
        filtered.sort((a, b) => {
            const metaA = loraIndex.get(a) || {};
            const metaB = loraIndex.get(b) || {};
            
            switch (sortBy) {
                case "downloads": return (metaB.downloadCount || 0) - (metaA.downloadCount || 0);
                case "likes": return (metaB.thumbsUpCount || 0) - (metaA.thumbsUpCount || 0);
                case "newest": return 0;
                case "name": default: return a.localeCompare(b);
            }
        });
        
        return filtered;
    }
    
    function buildTagList() {
        const allTags = new Set();
        loraIndex.forEach((meta, name) => {
            if (meta.tags && meta.tags.length > 0) {
                meta.tags.forEach(tag => allTags.add(tag));
            }
        });
        
        const sortedTags = Array.from(allTags).sort();
        tagContainer.innerHTML = "";
        selectedTagsContainer.innerHTML = "";
        
    sortedTags.forEach(tag => {
        const label = document.createElement("label");
        label.style.cssText = "display:inline-flex;align-items:center;gap:3px;font-size:0.8rem;color:#aaa;cursor:pointer;padding:2px 6px;background:#2a2a2a;border-radius:3px;";
            
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.value = tag;
            checkbox.style.cssText = "width:12px;height:12px;cursor:pointer;";
            
            const span = document.createElement("span");
            span.textContent = tag;
            span.style.cssText = "font-size:0.8rem;";
            
            label.append(checkbox, span);
            tagContainer.appendChild(label);
        });
        
        console.log(`[${NODE_CONFIG.logPrefix}] Built checkbox tag list with ${sortedTags.length} tags`);
    }
    
    function updateSelectedTagsDisplay() {
        const selectedTags = Array.from(tagContainer.querySelectorAll("input[type='checkbox']:checked"));
        selectedTagsContainer.innerHTML = "";
        
        if (selectedTags.length === 0) {
            selectedTagsContainer.innerHTML = "<span style='color:#666;font-size:0.8rem;'>No tags selected</span>";
            return;
        }
        
        selectedTags.forEach(cb => {
            const tagChip = document.createElement("span");
            tagChip.style.cssText = "display:flex;align-items:center;gap:3px;padding:2px 6px;background:#3a5a7a;color:#ddd;border-radius:3px;font-size:0.8rem;";
            
            const span = document.createElement("span");
            span.textContent = cb.value;
            
            const removeBtn = document.createElement("button");
            removeBtn.textContent = "×";
            removeBtn.style.cssText = "background:none;border:none;color:#ddd;cursor:pointer;font-size:1rem;padding:0 3px;line-height:1;";
            removeBtn.addEventListener("click", () => {
                cb.checked = false;
                updateSelectedTagsDisplay();
                renderAvailableLorasList();
            });
            
            tagChip.append(span, removeBtn);
            selectedTagsContainer.appendChild(tagChip);
        });
    }
    
    function renderAvailableLorasList() {
        // Используем widget.availableLoras чтобы получить актуальный список
        const currentAvailableLoras = widget.availableLoras || availableLoras;
        const filtered = getFilteredLoras(currentAvailableLoras);
        availableLorasList.innerHTML = "";

        // Обновляем счётчик (n/m - доступно с фильтрами / всего)
        const countEl = document.getElementById(`lora-count-${nodeId}`);
        if (countEl) {
            countEl.textContent = `(${filtered.length}/${currentAvailableLoras.length})`;
        }

        if (filtered.length === 0) {
            availableLorasList.innerHTML = "<div style='color:#666;font-size:0.8rem;text-align:center;padding:10px;'>No LoRAs found</div>";
            return;
        }
        
        filtered.forEach(loraName => {
            const div = document.createElement("div");
            div.className = "available-lora-item";
            div.style.cssText = "padding:4px;margin:2px 0;background:#2a2a2a;border-radius:3px;font-size:0.85rem;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:300px;";
            div.textContent = loraName;
            div.title = loraName;
            
            div.addEventListener("click", () => {
                availableLorasList.querySelectorAll("div.available-lora-item").forEach(d => {
                    d.style.background = "#2a2a2a";
                    d.classList.remove("selected-lora");
                });
                div.style.background = "#3a5a7a";
                div.classList.add("selected-lora");
            });
            
            availableLorasList.appendChild(div);
        });
        
        console.log(`[${NODE_CONFIG.logPrefix}] Rendered ${filtered.length} available LoRAs`);
    }
    
    async function loadLoraInfo(loraId, loraName, galleryContainer, galleryRow, triggersTileData) {
        console.log(`[${NODE_CONFIG.logPrefix}] 🔴 [START] loadLoraInfo for: ${loraName}`);
        console.log(`[${NODE_CONFIG.logPrefix}] - loraId:`, loraId);
        console.log(`[${NODE_CONFIG.logPrefix}] - triggersTileData:`, triggersTileData);

        // Находим элементы
        const infoTextElement = document.getElementById(`lora-info-text-${loraId}`);
        const wordsInput = document.getElementById(`lora-words-${loraId}`);
        console.log(`[${NODE_CONFIG.logPrefix}] - infoTextElement found:`, !!infoTextElement);
        console.log(`[${NODE_CONFIG.logPrefix}] - wordsInput found:`, !!wordsInput);

        if (infoTextElement) {
            infoTextElement.textContent = "Loading...";
            console.log(`[${NODE_CONFIG.logPrefix}] - Set Loading text`);
        }

        if (galleryContainer) galleryContainer.innerHTML = "";
        if (galleryRow) galleryRow.style.display = "none";

        console.log(`[${NODE_CONFIG.logPrefix}] 🟡 [STEP 1] Elements initialized`);

        try {
            // Загружаем из кэша
            console.log(`[${NODE_CONFIG.logPrefix}] 🟢 [STEP 2] Loading cache...`);
            let cachedData = await loadLoraFromCache(loraName);
            console.log(`[${NODE_CONFIG.logPrefix}] - Cache loaded:`, !!cachedData);

            if (!cachedData) {
                console.log(`[${NODE_CONFIG.logPrefix}] No cache found, fetching from Civitai...`);
                if (infoTextElement) infoTextElement.textContent = "Fetching from Civitai...";

                cachedData = await updateCivitaiCache(loraName);
                console.log(`[${NODE_CONFIG.logPrefix}] - Civitai data loaded:`, !!cachedData);

                if (!cachedData) {
                    if (infoTextElement) infoTextElement.textContent = "LoRA not found on Civitai";
                    return;
                }
            }

            console.log(`[${NODE_CONFIG.logPrefix}] 🟡 [STEP 3] Building info...`);

            // Собираем все данные в один массив
            const infoParts = [];

            // Имя LoRA (кликабельное)
            if (cachedData.name) {
                if (cachedData.civitai) {
                    infoParts.push(`<a href="${cachedData.civitai}" target="_blank" style="color:#4a9eff;text-decoration:none;font-weight:bold;">${cachedData.name}</a>`);
                } else {
                    infoParts.push(`<strong>${cachedData.name}</strong>`);
                }
            }

            // Дата создания и обновления (если есть)
            const dateParts = [];
            if (cachedData.createdAt) {
                const created = new Date(cachedData.createdAt);
                dateParts.push(`📅 Created: ${created.toLocaleDateString()}`);
            }
            if (cachedData.updatedAt) {
                const updated = new Date(cachedData.updatedAt);
                dateParts.push(`🔄 Updated: ${updated.toLocaleDateString()}`);
            }
            if (dateParts.length > 0) {
                infoParts.push(dateParts.join(" | "));
            }

            // Base Model
            if (cachedData.baseModel && cachedData.baseModel !== "Unknown") {
                infoParts.push(`🧩 ${cachedData.baseModel}`);
            }

            // Strength range
            if (cachedData.strengthMin && cachedData.strengthMax) {
                infoParts.push(`⚖️ ${cachedData.strengthMin} - ${cachedData.strengthMax}`);
            }

            // NSFW Level
            const nsfwLevel = cachedData.nsfwLevel || 0;
            infoParts.push(`🔞 ${nsfwLevel}/10`);

            // Downloads & Likes
            if (cachedData.downloadCount && cachedData.thumbsUpCount) {
                infoParts.push(`👤 ${cachedData.downloadCount.toLocaleString()} | 👍 ${cachedData.thumbsUpCount.toLocaleString()}`);
            }

            console.log(`[${NODE_CONFIG.logPrefix}] - infoParts:`, infoParts);

            // Соединяем всё в одну строку
            const infoHtml = infoParts.join(" | ");
            console.log(`[${NODE_CONFIG.logPrefix}] - infoHtml:`, infoHtml);

            if (infoTextElement) {
                infoTextElement.innerHTML = infoHtml || "No info available";
                console.log(`[${NODE_CONFIG.logPrefix}] ✅ Info displayed`);
            }

            // Строим галерею
            galleryContainer.innerHTML = "";

            const imagesWithLocalFile = cachedData.images ? cachedData.images.filter(img => img.localFile) : [];
            const imagesWithoutLocalFile = cachedData.images ? cachedData.images.filter(img => !img.localFile) : [];

            console.log(`[${NODE_CONFIG.logPrefix}] - Images: ${imagesWithLocalFile.length} local, ${imagesWithoutLocalFile.length} remote`);

            
            // Если есть локальные картинки - показываем их
            if (imagesWithLocalFile.length > 0) {
                console.log(`[${NODE_CONFIG.logPrefix}] Building gallery with ${imagesWithLocalFile.length} local images`);
                
                imagesWithLocalFile.forEach((img, idx) => {
                    const isVideo = img.url && img.url.endsWith(".mp4");
                    const thumbContainer = document.createElement("div");
                    thumbContainer.style.cssText = "flex:0 0 auto;width:100px;height:100px;position:relative;border-radius:3px;cursor:pointer;background:#333;overflow:hidden;";
                    
                    let relativePath = img.localFile;
                    if (relativePath.startsWith("loras/")) relativePath = relativePath.replace("loras/", "");
                    if (relativePath.startsWith("ComfyUI_KelaJit/")) relativePath = relativePath.replace("ComfyUI_KelaJit/", "");
                    const localSrc = `/kelajit/view?filename=${encodeURIComponent(relativePath)}`;
                    
                    let thumbElement;
                    if (isVideo) {
                        thumbElement = document.createElement("video");
                        thumbElement.muted = true;
                        thumbElement.loop = true;
                        thumbElement.playsInline = true;
                        thumbElement.style.cssText = "width:100%;height:100%;object-fit:cover;";
                        thumbElement.src = localSrc;
                        thumbElement.addEventListener("mouseenter", () => thumbElement.play());
                        thumbElement.addEventListener("mouseleave", () => { thumbElement.pause(); thumbElement.currentTime = 0; });
                        const badge = document.createElement("div");
                        badge.textContent = "🎬";
                        badge.style.cssText = "position:absolute;top:2px;right:2px;font-size:0.7rem;background:rgba(0,0,0,0.7);color:#fff;padding:1px 4px;border-radius:3px;pointer-events:none;";
                        thumbContainer.appendChild(badge);
                    } else {
                        thumbElement = document.createElement("img");
                        thumbElement.style.cssText = "width:100%;height:100%;object-fit:contain;";
                        thumbElement.src = localSrc;
                    }
                    
                    thumbElement.addEventListener("error", (e) => {
                        console.error(`[${NODE_CONFIG.logPrefix}] Load error: ${localSrc}`);
                        thumbContainer.style.background = "#5a2a2a";
                    });
                    
                    thumbContainer.appendChild(thumbElement);
                    
                    // Контекстное меню на правой кнопке мыши
                    thumbContainer.addEventListener("contextmenu", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const modal = getImageModal();
                        const modalImgData = { ...img, isVideo: isVideo, imageUrl: localSrc };
                        console.log(`[${NODE_CONFIG.logPrefix}] Context menu on image:`, modalImgData);
                        getContextMenuItem().show(e.pageX, e.pageY, modalImgData);
                    });
                        
                    // Клик для открытия модального окна
                    thumbContainer.addEventListener("click", () => {
                        const modal = getImageModal();
                        const modalImgData = { ...img, isVideo: isVideo, imageUrl: localSrc };
                        console.log(`[${NODE_CONFIG.logPrefix}] Opening modal: ${localSrc}`);
                        modal.show(localSrc, modalImgData);
                    });
                        
                    galleryContainer.appendChild(thumbContainer);
                });
            }
            
            // Если есть нескачанные картинки - показываем кнопку Download
            if (imagesWithoutLocalFile.length > 0) {
                // Находим или создаём galleryHeader
                let galleryHeader = galleryRow.querySelector("div");
                if (!galleryHeader) {
                    galleryHeader = document.createElement("div");
                    galleryHeader.style.cssText = "display:flex;align-items:center;gap:10px;";
                    
                    const galleryLabel = document.createElement("label");
                    galleryLabel.textContent = "Gallery";
                    galleryLabel.style.cssText = "font-size:0.75rem;color:#aaa;";
                    
                    galleryHeader.appendChild(galleryLabel);
                    galleryRow.insertBefore(galleryHeader, galleryContainer);
                }
                
                // Удаляем старую кнопку если есть
                const oldBtn = document.getElementById(`lora-download-${loraId}`);
                if (oldBtn) oldBtn.remove();
                
                const downloadBtn = document.createElement("button");
                downloadBtn.id = `lora-download-${loraId}`;
                downloadBtn.textContent = `⬇️ ${imagesWithoutLocalFile.length}`;
                downloadBtn.title = `Download ${imagesWithoutLocalFile.length} images to local cache`;
                downloadBtn.style.cssText = "padding:2px 8px;background:#2a5a7a;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:0.8rem;opacity:0.8;white-space:nowrap;flex-shrink:0;";

                downloadBtn.addEventListener("mouseenter", () => downloadBtn.style.opacity = "1");
                downloadBtn.addEventListener("mouseleave", () => downloadBtn.style.opacity = "0.8");

                downloadBtn.addEventListener("click", async () => {
                    downloadBtn.disabled = true;
                    downloadBtn.textContent = "⏳";

                    console.log(`[${NODE_CONFIG.logPrefix}] Downloading ${imagesWithoutLocalFile.length} images...`);
                    const downloadedImages = await downloadAndCacheImages(loraName, imagesWithoutLocalFile);

                    if (downloadedImages.length > 0) {
                        const updatedImages = cachedData.images.map(img => {
                            const downloaded = downloadedImages.find(d => d.url === img.url);
                            if (downloaded) return downloaded;
                            return img;
                        });
                        cachedData.images = updatedImages;

                        await saveLoraToCache(loraName, cachedData);

                        console.log(`[${NODE_CONFIG.logPrefix}] Download complete, reloading...`);
                        // Удаляем кнопку после успешной загрузки
                        const btn = document.getElementById(`lora-download-${loraId}`);
                        if (btn) btn.remove();
                        // Перезагружаем галерею
                        await loadLoraInfo(loraId, loraName, galleryContainer, galleryRow, triggersTileData);
                    } else {
                        downloadBtn.disabled = false;
                        downloadBtn.textContent = "❌";
                        setTimeout(() => {
                            const btn = document.getElementById(`lora-download-${loraId}`);
                            if (btn) btn.textContent = `⬇️ ${imagesWithoutLocalFile.length}`;
                        }, 2000);
                    }
                });

                galleryHeader.appendChild(downloadBtn);
            }
            
            // Если нет картинок вообще
            if (imagesWithLocalFile.length === 0 && imagesWithoutLocalFile.length === 0) {
                const noImages = document.createElement("div");
                noImages.textContent = "No images available";
                noImages.style.cssText = "color:#666;font-size:0.85rem;padding:20px;text-align:center;";
                galleryContainer.appendChild(noImages);
            }
            
            galleryRow.style.display = "block";
            
            // Строим триггеры (чекбоксы)
            const triggers = cachedData.triggers || [];
            console.log(`[${NODE_CONFIG.logPrefix}] Building triggers, count: ${triggers.length}, wordsInput:`, !!wordsInput);
            if (triggers && triggers.length > 0) {
                const triggersContainer = document.getElementById(`lora-triggers-${loraId}`);
                const triggersRow = document.getElementById(`lora-triggers-row-${loraId}`);

                if (triggersContainer && triggersRow) {
                    triggersContainer.innerHTML = "";

                    triggers.forEach(trigger => {
                        const label = document.createElement("label");
                        label.style.cssText = "display:flex;align-items:center;gap:3px;font-size:0.8rem;color:#aaa;cursor:pointer;padding:2px 6px;background:#2a2a2a;border-radius:3px;";

                        const checkbox = document.createElement("input");
                        checkbox.type = "checkbox";
                        checkbox.value = trigger;
                        checkbox.style.cssText = "width:12px;height:12px;cursor:pointer;";

                        const span = document.createElement("span");
                        span.textContent = trigger;
                        span.style.cssText = "font-size:0.8rem;";

                        label.append(checkbox, span);
                        triggersContainer.appendChild(label);
                    });

                    triggersRow.style.display = "flex";
                }
            }
            
            const triggersTileDataRef = triggersTileData;
            if (triggersTileDataRef && wordsInput) {
                console.log(`[${NODE_CONFIG.logPrefix}] loadLoraInfo: syncing wordsInput from tileData.triggers = "${triggersTileDataRef.triggers}"`);
                wordsInput.value = triggersTileDataRef.triggers || '';
                console.log(`[${NODE_CONFIG.logPrefix}] - wordsInput value set to: "${wordsInput.value}"`);
            } else if (wordsInput) {
                const triggersForFlow = cachedData.triggersForFlow || [];
                wordsInput.value = triggersForFlow.join(', ');
                console.log(`[${NODE_CONFIG.logPrefix}] loadLoraInfo: loaded from cache = "${wordsInput.value}"`);
            }

                console.log(`[${NODE_CONFIG.logPrefix}] ✅ [END] loadLoraInfo complete for ${loraName}`);
                console.log(`[${NODE_CONFIG.logPrefix}] 🔴 [FINAL] About to close loadLoraInfo for ${loraName}`);
                
            } catch (e) {
            console.error(`[${NODE_CONFIG.logPrefix}] ❌ [ERROR] in loadLoraInfo:`, e);
            console.error(`[${NODE_CONFIG.logPrefix}] Stack:`, e.stack);
            if (infoTextElement) infoTextElement.textContent = "Error: " + e.message;
        }
    }
        
    // Создать плитку с детализацией (раскрытие вниз)
    async function createLoraTile(loraName, loraId) {
        const tile = document.createElement("div");
        tile.className = "lora-tile";
        tile.style.cssText = "background:#2a2a2a;border:1px solid #444;border-radius:6px;margin-bottom:8px;overflow:hidden;width:780px;max-width:780px;flex-shrink:0;";
        
        // Сначала загружаем кэш, чтобы получить triggers
        let cachedData = null;
        try {
            cachedData = await loadLoraFromCache(loraName);
        } catch (e) {
            console.log(`[${NODE_CONFIG.logPrefix}] Failed to load cache for ${loraName}:`, e);
        }
        
        const triggersForFlow = cachedData?.triggersForFlow || [];
        const triggersValue = triggersForFlow.join(', ');
        console.log(`[${NODE_CONFIG.logPrefix}] Loaded triggers for tile: "${triggersValue}"`);
        
        const tileData = {
            id: loraId,
            lora_name: loraName,
            strength: 1.0,
            enabled: true,
            triggers: triggersValue  // Сразу заполняем из кэша
        };
        lorasList.push(tileData);
        
        // Заголовок плитки (всегда виден)
        const header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;gap:8px;padding:10px;background:#333;cursor:pointer;width:780px;max-width:780px;";
        // Стрелка разворачивания
        const expandBtn = document.createElement("button");
        expandBtn.textContent = "▶";
        expandBtn.id = `lora-expand-${loraId}`;
        expandBtn.style.cssText = "width:24px;height:24px;background:#444;color:#ddd;border:1px solid #555;border-radius:4px;cursor:pointer;font-size:0.8rem;flex-shrink:0;";
        expandBtn.title = "Show/Hide details";
        
        // Название LoRA
        const loraNameSpan = document.createElement("span");
        loraNameSpan.style.cssText = "font-size:0.85rem;font-weight:bold;color:#ddd;min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:400px;";
        loraNameSpan.textContent = loraName;
        loraNameSpan.title = loraName;
        
        // Strength с полем и слайдером
        const strengthContainer = document.createElement("div");
        strengthContainer.style.cssText = "display:flex;align-items:center;gap:5px;flex-shrink:0;";
        
        const strengthLabel = document.createElement("span");
        strengthLabel.textContent = "Strength:";
        strengthLabel.style.cssText = "font-size:0.8rem;color:#aaa;white-space:nowrap;";
        
        const strengthInput = document.createElement("input");
        strengthInput.type = "number";
        strengthInput.step = "0.1";
        strengthInput.min = "0";
        strengthInput.max = "3";
        strengthInput.value = "1.0";
        strengthInput.style.cssText = "width:50px;padding:3px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:3px;font-size:0.8rem;flex-shrink:0;";
        
        const strengthSlider = document.createElement("input");
        strengthSlider.type = "range";
        strengthSlider.step = "0.1";
        strengthSlider.min = "0";
        strengthSlider.max = "3";
        strengthSlider.value = "1.0";
        strengthSlider.style.cssText = "width:70px;cursor:pointer;flex-shrink:0;";
        
        strengthContainer.append(strengthLabel, strengthInput, strengthSlider);
        
        // Кнопка удаления
        const removeBtn = document.createElement("button");
        removeBtn.textContent = "✕";
        removeBtn.id = `lora-remove-${loraId}`;
        removeBtn.title = "Remove LoRA from list";
        removeBtn.style.cssText = "width:28px;height:28px;background:#5a2a2a;color:#fff;border:1px solid #7a4a4a;border-radius:4px;cursor:pointer;font-size:1rem;flex-shrink:0;";
        
        // Левая группа элементов (expand + name)
        const leftSection = document.createElement("div");
        leftSection.style.cssText = "display:flex;align-items:center;gap:8px;flex:1;min-width:0;";
        leftSection.append(expandBtn, loraNameSpan);
        
        // Правая группа элементов (strength + remove + clear cache)
        const rightActions = document.createElement("div");
        rightActions.style.cssText = "display:flex;align-items:center;gap:8px;flex-shrink:0;margin-left:auto;";
        rightActions.append(strengthContainer, removeBtn);
        
        header.append(leftSection, rightActions);
        tile.appendChild(header);
        
        // Детализация (скрыта по умолчанию)
        const details = document.createElement("div");
        details.className = "lora-tile-details";
        details.style.cssText = "display:none;padding:10px;background:#2a2a2a;border-top:1px solid #444;";
        
        // Row 1: Triggers (manual) - Сверху
        const wordsRow = document.createElement("div");
        wordsRow.style.cssText = "display:flex;flex-direction:row;gap:5px;align-items:center;";

        const wordsInput = document.createElement("textarea");
        wordsInput.id = `lora-words-${loraId}`;
        wordsInput.rows = 1;
        wordsInput.placeholder = "Triggers For Flow...";  // Добавил троеточие
        wordsInput.style.cssText = "flex:1;padding:4px;background:#1a1a1a;color:#ddd;border:1px solid #555;border-radius:4px;font-size:0.85rem;resize:vertical;min-height:24px;";
        wordsInput.value = triggersValue;

        const saveButton = document.createElement("button");
        saveButton.id = `lora-save-${loraId}`;
        saveButton.innerHTML = "💾";
        saveButton.title = "Save triggers to cache";
        saveButton.style.cssText = "background:none;border:none;color:#4a9eff;font-size:1rem;cursor:pointer;padding:4px 8px;opacity:0.7;flex-shrink:0;";
        saveButton.addEventListener("mouseenter", () => saveButton.style.opacity = "1");
        saveButton.addEventListener("mouseleave", () => saveButton.style.opacity = "0.7");

        wordsRow.append(wordsInput, saveButton);
        details.appendChild(wordsRow);

        saveButton.addEventListener("click", async () => {
            saveButton.textContent = "⏳";
            let cachedData = await loadLoraFromCache(loraName);
            const triggers = wordsInput.value.trim().split(',').map(word => word.trim()).filter(word => word.length > 0);

            if (cachedData) {
                cachedData.triggersForFlow = [...triggers];  // Сохраняем только triggersForFlow

                const success = await saveLoraToCache(loraName, cachedData);

                if (success) {
                    console.log(`[${NODE_CONFIG.logPrefix}] ✅ Saved triggers to cache:`, triggers);
                    saveButton.textContent = "✅";
                    setTimeout(() => saveButton.textContent = "💾", 2000);
                } else {
                    saveButton.textContent = "❌";
                    setTimeout(() => saveButton.textContent = "💾", 2000);
                }
            } else {
                saveButton.textContent = "❌";
                setTimeout(() => saveButton.textContent = "💾", 2000);
            }
        });
        
        // details.appendChild(saveButton);
        
        // Row 2: Triggers (checkboxes) - слева слово, справа чекбоксы в строку
        const triggersRow = document.createElement("div");
        triggersRow.id = `lora-triggers-row-${loraId}`;
        triggersRow.style.cssText = "margin-top:8px;display:none;align-items:flex-start;gap:8px;";

        const triggersLabel = document.createElement("label");
        triggersLabel.textContent = "Triggers:";
        triggersLabel.style.cssText = "flex-shrink:0;font-size:0.8rem;color:#aaa;";

        const triggersContainer = document.createElement("div");
        triggersContainer.id = `lora-triggers-${loraId}`;
        triggersContainer.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;flex:1;";

        triggersRow.append(triggersLabel, triggersContainer);
        details.appendChild(triggersRow);
        
        // Row 3: Info - ОДНА СТРОКА (вместо двух колонок)
        const infoRow = document.createElement("div");
        infoRow.id = `lora-info-${loraId}`;
        infoRow.style.cssText = "margin-top:8px;font-size:0.8rem;color:#888;";

        const infoText = document.createElement("div");
        infoText.id = `lora-info-text-${loraId}`;
        infoText.style.cssText = "white-space:normal;word-break:break-word;cursor:text;user-select:text;";

        infoRow.appendChild(infoText);
        details.appendChild(infoRow);
        
        // Row 4: Additional Note (Description) - Внизу на обе колонки
        const noteRow = document.createElement("div");
        noteRow.id = `lora-note-row-${loraId}`;
        noteRow.style.cssText = "display:none;margin-top:8px;";
        
        const noteLabel = document.createElement("label");
        noteLabel.textContent = "Description:";
        noteLabel.style.cssText = "display:block;font-size:0.8rem;color:#aaa;margin-bottom:3px;";
        
        const noteText = document.createElement("div");
        noteText.id = `lora-note-${loraId}`;
        noteText.style.cssText = "font-size:0.85rem;color:#888;white-space:pre-wrap;word-break:break-word;padding:8px;background:#1a1a1a;border-radius:4px;max-height:150px;overflow-y:auto;cursor:text;user-select:text;";
        
        noteRow.append(noteLabel, noteText);
        details.appendChild(noteRow);
        
        // Row 4: Gallery with horizontal scroll
        const galleryRow = document.createElement("div");
        galleryRow.id = `lora-gallery-row-${loraId}`;
        galleryRow.style.cssText = "margin-top:8px;display:none;flex-direction:column;gap:4px;";

        // Лейбл с кнопкой справа
        const galleryHeader = document.createElement("div");
        galleryHeader.style.cssText = "display:flex;align-items:center;gap:10px;";

        const galleryLabel = document.createElement("label");
        galleryLabel.textContent = "Gallery";
        galleryLabel.style.cssText = "font-size:0.8rem;color:#aaa;";

        galleryHeader.appendChild(galleryLabel);
        galleryRow.appendChild(galleryHeader);

        const galleryContainer = document.createElement("div");
        galleryContainer.id = `lora-gallery-${loraId}`;
        galleryContainer.style.cssText = "display:flex;gap:4px;overflow-x:auto;overflow-y:hidden;padding:4px 0;scroll-behavior:smooth;flex-basis:auto;max-width:100%;";

        galleryRow.appendChild(galleryContainer);
        details.appendChild(galleryRow);
        
        tile.appendChild(details);
        
        // Отправляем данные на Python после создания плитки (triggers уже загружен из кэша)
        sendLorasWithDebounce(nodeId, lorasList);
        
        // Event handlers
        strengthInput.addEventListener("input", () => {
            strengthSlider.value = strengthInput.value;
            tileData.strength = parseFloat(strengthInput.value);
            sendLorasWithDebounce(nodeId, lorasList);
            node.setDirtyCanvas(true, false);
        });
        
        strengthSlider.addEventListener("input", () => {
            strengthInput.value = strengthSlider.value;
            tileData.strength = parseFloat(strengthSlider.value);
            sendLorasWithDebounce(nodeId, lorasList);
            node.setDirtyCanvas(true, false);
        });
        
        wordsInput.addEventListener("input", () => {
            // Сохраняем текст в tileData для передачи на Python
            tileData.triggers = wordsInput.value;
            console.log(`[${NODE_CONFIG.logPrefix}] Input changed: "${wordsInput.value}"`);
            // Отправляем на Python
            sendLorasWithDebounce(nodeId, lorasList);
            // Помечаем canvas как измененный
            node.setDirtyCanvas(true, true);
        });
        
        removeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const idx = lorasList.findIndex(t => t.id === loraId);
            if (idx !== -1) lorasList.splice(idx, 1);
            tile.remove();
            sendLorasWithDebounce(nodeId, lorasList);
            node.setDirtyCanvas(true, true);
            
            // Перерисовать список доступных LoRA (использует widget.availableLoras)
            renderAvailableLorasList();
        });
        
        // Клик по заголовку раскрывает/скрывает детали (ТОЛЬКО по стрелке или имени)
        let isExpanded = false;
        expandBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            isExpanded = !isExpanded;
            details.style.display = isExpanded ? "block" : "none";
            expandBtn.textContent = isExpanded ? "▼" : "▶";

            if (isExpanded) {
                console.log(`[${NODE_CONFIG.logPrefix}] Opening tile, loading info...`);
                loadLoraInfo(loraId, loraName, galleryContainer, galleryRow, tileData);
            }
        });
        
        loraNameSpan.addEventListener("click", (e) => {
            e.stopPropagation();
            isExpanded = !isExpanded;
            details.style.display = isExpanded ? "block" : "none";
            expandBtn.textContent = isExpanded ? "▼" : "▶";

            if (isExpanded) {
                console.log(`[${NODE_CONFIG.logPrefix}] Opening tile, loading info...`);
                loadLoraInfo(loraId, loraName, galleryContainer, galleryRow, tileData);
            }
        });
        
        // Запрещаем изменение размера ноды
        node.resizable = false;
        const originalSize = [1120, 900];
        node.onResize = function(size) {
            return originalSize;
        };
        
        return tile;
    }

    // ==================== INITIALIZE ====================
    
    widget.cacheStatus.textContent = "⏳ Loading LoRAs from folder...";
    
    // Показываем статус загрузки в списке
    availableLorasList.innerHTML = '<div style="color:#888;font-size:0.75rem;text-align:center;padding:20px;">Loading LoRAs...</div>';
    
    // Автоматически создаём кэш для всех LoRA при загрузке
    console.log(`[${NODE_CONFIG.logPrefix}] Creating cache for all LoRAs...`);
    let cacheCount = 0;
    for (const loraName of availableLoras) {
        const cachedData = await loadLoraFromCache(loraName);
        if (!cachedData) {
            const newData = await updateCivitaiCache(loraName);
            if (newData) {
                cacheCount++;
            }
        }
    }
    console.log(`[${NODE_CONFIG.logPrefix}] Cache created for ${cacheCount} LoRAs`);
    
    const baseModels = await buildLoraIndex(availableLoras);
    
    // Проверяем, есть ли LoRA в папке
    if (availableLoras.length === 0) {
        widget.cacheStatus.textContent = "⚠️ No LoRAs found in folder";
        availableLorasList.innerHTML = '<div style="color:#ff6b6b;font-size:0.75rem;text-align:center;padding:20px;">⚠️ No LoRAs found in folder</div>';
    } else {
        widget.cacheStatus.textContent = `Cache ready (${cacheCount} updated, ${availableLoras.length} total)`;
        baseModels.sort().forEach(bm => {
            if (bm && bm !== "Unknown") {
                const option = document.createElement("option");
                option.value = bm;
                option.textContent = bm;
                baseModelSelect.appendChild(option);
            }
        });
        console.log(`[${NODE_CONFIG.logPrefix}] Base Model filter populated with ${baseModels.filter(b => b && b !== "Unknown").length} models`);
        
        buildTagList();
        renderAvailableLorasList();
        updateSelectedTagsDisplay();
    }
    
    // ==================== EVENT HANDLERS ====================
    
    searchInput.addEventListener("input", () => renderAvailableLorasList());
    sortBySelect.addEventListener("change", () => renderAvailableLorasList());
    baseModelSelect.addEventListener("change", () => renderAvailableLorasList());
    nsfwSelect.addEventListener("change", () => renderAvailableLorasList());
    
    tagContainer.addEventListener("change", (e) => {
        if (e.target.type === "checkbox") {
            updateSelectedTagsDisplay();
            renderAvailableLorasList();
        }
    });
    
    clearFiltersBtn.addEventListener("click", () => {
        searchInput.value = "";
        tagContainer.querySelectorAll("input[type='checkbox']").forEach(cb => cb.checked = false);
        updateSelectedTagsDisplay();
        sortBySelect.value = "name";
        baseModelSelect.value = "";
        nsfwSelect.value = "all";
        renderAvailableLorasList();
    });
    
    refreshCacheBtn.addEventListener("click", async () => {
        refreshCacheBtn.disabled = true;
        refreshCacheBtn.textContent = "⏳ Refreshing...";
        widget.cacheStatus.textContent = "Refreshing LoRA list...";
        
        // Обновляем список доступных LoRA
        const newAvailableLoras = await fetchLoras();
        console.log(`[${NODE_CONFIG.logPrefix}] Found ${newAvailableLoras.length} LoRAs`);
        
        // Обновляем доступные лоры в виджете
        widget.availableLoras = newAvailableLoras;
        
        // Обновляем список уже выбранных LoRA
        const selectedLoras = new Set(lorasList.map(l => l.lora_name).filter(n => n && n !== "None"));
        
        // Создаём кэш для новых LoRA
        let cacheCount = 0;
        for (const loraName of newAvailableLoras) {
            // Пропускаем уже выбранные
            if (selectedLoras.has(loraName)) continue;
            
            const cachedData = await loadLoraFromCache(loraName);
            if (!cachedData) {
                const newData = await updateCivitaiCache(loraName);
                if (newData) {
                    cacheCount++;
                }
            }
        }
        
        // Перестраиваем индекс для новых LoRA
        await buildLoraIndex(newAvailableLoras);
        
        refreshCacheBtn.disabled = false;
        refreshCacheBtn.textContent = "🔄 Refresh";
        widget.cacheStatus.textContent = `Refreshed: ${cacheCount} new LoRAs cached`;
        
        // Обновляем baseModel фильтр ПЕРЕД перерисовкой
        baseModelSelect.innerHTML = '<option value="">Any Model</option>';
        const baseModelsList = Array.from(new Set(loraIndex.values().map(m => m.baseModel))).filter(b => b && b !== "Unknown").sort();
        baseModelsList.forEach(bm => {
            const option = document.createElement("option");
            option.value = bm;
            option.textContent = bm;
            baseModelSelect.appendChild(option);
        });
        
        // Перерисовываем список ПОСЛЕ обновления индекса
        buildTagList();
        updateSelectedTagsDisplay();
        renderAvailableLorasList();
    });
    
    console.log(`[${NODE_CONFIG.logPrefix}] createCustomUI finished`);
    return widget;
}

// ==================== EXTENSION REGISTRATION ====================

console.log(`[${NODE_CONFIG.logPrefix}] Registering extension...`);

const existingExt = app.extensions.find(ext => ext.name === NODE_CONFIG.extName);
console.log(`[${NODE_CONFIG.logPrefix}] Existing extension found:`, !!existingExt);

if (!existingExt) {
    console.log(`[${NODE_CONFIG.logPrefix}] Registering new extension...`);
    app.registerExtension({
        name: NODE_CONFIG.extName,
        beforeRegisterNodeDef(nodeType, nodeData) {
            if (nodeData.name !== NODE_ID) return;
            
            console.log(`[${NODE_CONFIG.logPrefix}] ✅ Registering handler for: ${NODE_ID}`);
            
            const origOnNodeCreated = nodeType.prototype.onNodeCreated;
            nodeType.prototype.onNodeCreated = async function() {
                console.log(`[${NODE_CONFIG.logPrefix}] onNodeCreated called for node type: ${this.type}`);
                const result = origOnNodeCreated?.apply(this, arguments);
                const node = this;
                
                if (node.widgets && node.widgets.length > 0) {
                    node.widgets = node.widgets.filter(w => 
                        w.name === "model" || w.name === "clip"
                    );
                }
                
                const availableLoras = await fetchLoras();
                console.log(`[${NODE_CONFIG.logPrefix}] Loaded ${availableLoras.length} LoRAs`);
                
                const widget = await createCustomUI(node, availableLoras, node.id);
                console.log(`[${NODE_CONFIG.logPrefix}] Created custom UI widget`);
                
                return result;
            };
        },
    });
    console.log(`[${NODE_CONFIG.logPrefix}] Extension registered successfully!`);
} else {
    console.log(`[${NODE_CONFIG.logPrefix}] Extension already exists, skipping`);
}

console.log(`[${NODE_CONFIG.logPrefix}] Script finished loading`);
