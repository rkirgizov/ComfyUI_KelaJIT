// web/kelajit-loras-browser.js
// Optimized: instant UI, background caching, status bar

import { app } from "../../scripts/app.js";

const LOG_PREFIX = "[KelaJit Loras]";

async function fetchLocalLoras() {
    try {
        const res = await fetch("/kelajit/assets/loras/list");
        const data = await res.json();
        return data.success && Array.isArray(data.loras) ? data.loras : [];
    } catch (e) {
        console.error(LOG_PREFIX, "fetchLocalLoras error:", e);
        return [];
    }
}

// autoFetch = false — only reads local disk cache, never hits Civitai
async function loadLoraCache(loraName, autoFetch = true) {
    try {
        const res = await fetch(`/kelajit/lora-cache/load?name=${encodeURIComponent(loraName)}`);
        const data = await res.json();
        if (data.success && data.data) {
            return data.data;
        }
        if (!autoFetch) return null;

        // Fallback to Civitai only when explicitly allowed
        const updateRes = await fetch("/kelajit/civitai/update-cache", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lora_name: loraName })
        });
        const updateData = await updateRes.json();
        if (updateData.success && updateData.data) {
            return updateData.data;
        }
        return null;
    } catch (e) {
        console.error(LOG_PREFIX, "loadLoraCache error:", e);
        return null;
    }
}

async function saveLoraImage(loraName, imageBlob, imageName) {
    try {
        const formData = new FormData();
        formData.append("lora_name", loraName);
        formData.append("image", imageBlob, imageName);
        const res = await fetch("/kelajit/lora-cache/image", { method: "POST", body: formData });
        const data = await res.json();
        return data.success ? data.filename : null;
    } catch (e) {
        console.error(LOG_PREFIX, "saveLoraImage error:", e);
        return null;
    }
}

async function saveLoraCache(loraName, data) {
    try {
        const res = await fetch("/kelajit/lora-cache/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lora_name: loraName, data: data })
        });
        return res.ok;
    } catch (e) {
        console.error(LOG_PREFIX, "saveLoraCache error:", e);
        return false;
    }
}

function createIconButton(icon, title) {
    const btn = document.createElement("button");
    btn.innerHTML = icon;
    btn.title = title;
    btn.style.cssText = "padding:8px 10px;background:#252525;color:#888;border:none;border-radius:6px;cursor:pointer;font-size:1rem;position:relative;";
    return btn;
}

function createLorasBrowserUI(container) {
    container.style.cssText = "display:flex;flex-direction:column;height:100%;color:#ddd;";

    // ===== HEADER =====
    const header = document.createElement("div");
    header.style.cssText = "padding:12px 16px;display:flex;flex-direction:column;gap:12px;flex-shrink:0;";

    // Row 1: Settings placeholder
    const settingsRow = document.createElement("div");
    settingsRow.style.cssText = "height:32px;background:#1e1e1e;border-radius:6px;";
    header.appendChild(settingsRow);

    // Row 2: Tabs
    const tabsRow = document.createElement("div");
    tabsRow.style.cssText = "display:flex;gap:8px;";

    const tabLocal = document.createElement("button");
    tabLocal.textContent = "Local";
    tabLocal.style.cssText = "flex:1;padding:6px;background:#4a9eff;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.85rem;font-weight:600;";

    const tabCivitai = document.createElement("button");
    tabCivitai.textContent = "Civitai";
    tabCivitai.style.cssText = "flex:1;padding:6px;background:#252525;color:#888;border:none;border-radius:6px;cursor:pointer;font-size:0.85rem;";

    tabsRow.append(tabLocal, tabCivitai);
    header.appendChild(tabsRow);

    // Row 3: Search + buttons
    const searchRow = document.createElement("div");
    searchRow.style.cssText = "display:flex;gap:8px;align-items:center;";

    const searchWrap = document.createElement("div");
    searchWrap.style.cssText = "flex:1;position:relative;";

    const searchIcon = document.createElement("span");
    searchIcon.textContent = "🔍";
    searchIcon.style.cssText = "position:absolute;left:12px;top:50%;transform:translateY(-50%);color:#888;font-size:0.9rem;pointer-events:none;";

    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.placeholder = "Search LoRAs...";
    searchInput.style.cssText = "width:100%;box-sizing:border-box;padding:8px 12px 8px 36px;background:#252525;border:none;border-radius:8px;color:#ddd;font-size:0.85rem;outline:none;";

    searchWrap.append(searchIcon, searchInput);
    searchRow.appendChild(searchWrap);

    const searchSettingsBtn = createIconButton("⚙️", "Search by...");
    const filterBtn = createIconButton("🔧", "Filter by...");
    const sortBtn = createIconButton("📊", "Sort by...");
    const resetBtn = createIconButton("↺", "Reset all");

    searchRow.append(searchSettingsBtn, filterBtn, sortBtn, resetBtn);
    header.appendChild(searchRow);

    container.appendChild(header);

    // ===== STATUS ROW (between header and grid) =====
    const statusRow = document.createElement("div");
    statusRow.style.cssText = "display:none;align-items:center;justify-content:center;gap:12px;padding:8px 16px;background:#1e1e1e;border-bottom:1px solid #333;flex-shrink:0;";

    const statusText = document.createElement("span");
    statusText.style.cssText = "font-size:0.8rem;color:#aaa;";

    const progressBar = document.createElement("div");
    progressBar.style.cssText = "width:120px;height:6px;background:#333;border-radius:3px;overflow:hidden;display:none;";
    const progressFill = document.createElement("div");
    progressFill.style.cssText = "width:0%;height:100%;background:#4a9eff;transition:width 0.3s;";
    progressBar.appendChild(progressFill);

    const fetchAllBtn = document.createElement("button");
    fetchAllBtn.textContent = "Fetch Missing";
    fetchAllBtn.style.cssText = "padding:6px 14px;background:#2a5a7a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.8rem;font-weight:600;";

    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "✕";
    cancelBtn.title = "Stop fetching";
    cancelBtn.style.cssText = "padding:4px 8px;background:#5a2a2a;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:0.8rem;display:none;";

    statusRow.append(statusText, progressBar, fetchAllBtn, cancelBtn);
    container.appendChild(statusRow);

    // ===== CONTENT =====
    const localContainer = document.createElement("div");
    localContainer.style.cssText = "flex:1;display:flex;flex-direction:column;overflow:hidden;";

    const scrollArea = document.createElement("div");
    scrollArea.style.cssText = "flex:1;overflow-y:auto;padding:0 16px 16px 16px;";

    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:12px;";
    scrollArea.appendChild(grid);
    localContainer.appendChild(scrollArea);

    const footer = document.createElement("div");
    footer.style.cssText = "padding:8px 16px;font-size:0.75rem;color:#888;text-align:center;border-top:1px solid #333;flex-shrink:0;background:#1a1a1a;";
    localContainer.appendChild(footer);

    const civitaiContainer = document.createElement("div");
    civitaiContainer.style.cssText = "flex:1;overflow-y:auto;padding:0 16px 16px 16px;display:none;";
    civitaiContainer.innerHTML = '<div style="color:#666;text-align:center;padding:40px;font-size:0.85rem;">Civitai browser (coming soon)</div>';

    container.append(localContainer, civitaiContainer);

    // ===== TAB SWITCHING =====
    function setTab(tab) {
        if (tab === "local") {
            localContainer.style.display = "flex";
            civitaiContainer.style.display = "none";
            tabLocal.style.cssText = "flex:1;padding:6px;background:#4a9eff;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.85rem;font-weight:600;";
            tabCivitai.style.cssText = "flex:1;padding:6px;background:#252525;color:#888;border:none;border-radius:6px;cursor:pointer;font-size:0.85rem;";
        } else {
            localContainer.style.display = "none";
            civitaiContainer.style.display = "flex";
            tabLocal.style.cssText = "flex:1;padding:6px;background:#252525;color:#888;border:none;border-radius:6px;cursor:pointer;font-size:0.85rem;";
            tabCivitai.style.cssText = "flex:1;padding:6px;background:#4a9eff;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.85rem;font-weight:600;";
        }
    }

    tabLocal.addEventListener("click", () => setTab("local"));
    tabCivitai.addEventListener("click", () => setTab("civitai"));

    // ===== STATE =====
    let localLoras = [];
    let baseModels = new Set();
    const loraIndex = new Map();
    let isBackgroundCaching = false;
    let shouldStopCaching = false; 

    const searchSettings = {
        byName: true,
        byDescription: true,
        byTags: true,
        byTriggers: true
    };

    const filters = {
        baseModel: "all",
        nsfw: "all"
    };

    const sortSettings = {
        by: "name",
        reverse: false
    };

    // ===== DROPDOWNS =====
    let lastOpenedBtn = null;

    function closeAllDropdowns() {
        document.querySelectorAll(".kj-dropdown").forEach(d => d.remove());
        lastOpenedBtn = null;
    }

    function createDropdown(anchorBtn, buildContentFn) {
        const existing = document.querySelector(".kj-dropdown");
        if (existing && lastOpenedBtn === anchorBtn) {
            closeAllDropdowns();
            return;
        }
        closeAllDropdowns();
        lastOpenedBtn = anchorBtn;

        const dd = document.createElement("div");
        dd.className = "kj-dropdown";
        dd.style.cssText = "position:fixed;z-index:99999;background:#252525;border:1px solid #444;border-radius:8px;padding:12px;min-width:220px;box-shadow:0 8px 32px rgba(0,0,0,0.8);display:flex;flex-direction:column;gap:6px;";

        const rect = anchorBtn.getBoundingClientRect();
        dd.style.top = (rect.bottom + 4) + "px";
        dd.style.left = Math.min(rect.left, window.innerWidth - 240) + "px";

        buildContentFn(dd);
        document.body.appendChild(dd);

        setTimeout(() => {
            const handler = (e) => {
                if (!dd.contains(e.target) && e.target !== anchorBtn) {
                    dd.remove();
                    document.removeEventListener("click", handler);
                    if (lastOpenedBtn === anchorBtn) lastOpenedBtn = null;
                }
            };
            document.addEventListener("click", handler);
        }, 0);
    }

    // ===== INDICATORS (blue dot) =====
    function setIndicator(btn, active) {
        let dot = btn.querySelector(".kj-indicator");
        if (active) {
            if (!dot) {
                dot = document.createElement("span");
                dot.className = "kj-indicator";
                dot.style.cssText = "position:absolute;top:2px;right:2px;width:6px;height:6px;background:#4a9eff;border-radius:50%;pointer-events:none;box-shadow:0 0 4px #4a9eff;";
                btn.appendChild(dot);
            }
        } else if (dot) {
            dot.remove();
        }
    }

    function updateIndicators() {
        const searchDefault = searchSettings.byName && searchSettings.byDescription && searchSettings.byTags && searchSettings.byTriggers;
        setIndicator(searchSettingsBtn, !searchDefault);

        const filterDefault = filters.baseModel === "all" && filters.nsfw === "all";
        setIndicator(filterBtn, !filterDefault);

        const sortDefault = sortSettings.by === "name" && !sortSettings.reverse;
        setIndicator(sortBtn, !sortDefault);
    }

    // ===== STATUS BAR =====
    function updateStatusBar() {
        const cached = localLoras.filter(n => {
            const m = loraIndex.get(n);
            return m && m.baseModel !== "Unknown";
        }).length;
        const total = localLoras.length;

        if (cached < total) {
            statusRow.style.display = "flex";
            statusText.textContent = isBackgroundCaching
                ? `Fetching... ${cached} / ${total}`
                : `Cached: ${cached} / ${total}`;
            fetchAllBtn.style.display = isBackgroundCaching ? "none" : "inline-block";
            cancelBtn.style.display = isBackgroundCaching ? "inline-block" : "none";
            fetchAllBtn.disabled = isBackgroundCaching;
        } else {
            statusRow.style.display = "none";
        }
    }

    cancelBtn.addEventListener("click", () => {
        shouldStopCaching = true;
        console.log(LOG_PREFIX, "User cancelled background caching");
    });

    // ===== BACKGROUND CACHING =====
    async function cacheSingleLora(name) {
        // 1. Try existing cache
        let cached = await loadLoraCache(name, false);

        // 2. If missing or incomplete — FORCE fetch from Civitai
        if (!cached || cached.baseModel === "Unknown" || !cached.baseModel) {
            console.log(LOG_PREFIX, "Force fetching from Civitai:", name);
            try {
                const updateRes = await fetch("/kelajit/civitai/update-cache", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ lora_name: name })
                });
                const updateData = await updateRes.json();
                if (updateData.success && updateData.data) {
                    cached = updateData.data;
                } else {
                    return false;
                }
            } catch (e) {
                console.error(LOG_PREFIX, "Failed to fetch", name, e);
                return false;
            }
        }

        // 3. Write to index
        if (cached) {
            const meta = {
                baseModel: cached.baseModel || "Unknown",
                description: cached.description || cached.additionalNote || "",
                tags: cached.tags || [],
                triggers: cached.triggers || cached.trainedWords || cached.triggersForFlow || [],
                downloadCount: cached.downloadCount || 0,
                thumbsUpCount: cached.thumbsUpCount || 0,
                createdAt: cached.createdAt || 0,
                nsfwLevel: cached.nsfwLevel || 0,
                images: cached.images || [],
                previewImage: cached.previewImage || "",
                civitai: cached.civitai || ""
            };
            loraIndex.set(name, meta);
            if (meta.baseModel && meta.baseModel !== "Unknown") baseModels.add(meta.baseModel);
            return true;
        }
        return false;
    }

    async function startBackgroundCaching(specificNames = null) {
        if (isBackgroundCaching) return;
        isBackgroundCaching = true;
        shouldStopCaching = false;
        updateStatusBar();

        const targets = specificNames || localLoras.filter(n => {
            const m = loraIndex.get(n);
            return !m || m.baseModel === "Unknown";
        });

        if (targets.length === 0) {
            isBackgroundCaching = false;
            updateStatusBar();
            return;
        }

        const total = targets.length;
        let done = 0;

        progressBar.style.display = "block";
        progressFill.style.width = "0%";

        // Process ONE at a time so Cancel works immediately after current request
        for (const name of targets) {
            if (shouldStopCaching) {
                console.log(LOG_PREFIX, "Background caching stopped by user");
                break;
            }

            const ok = await cacheSingleLora(name);
            if (ok) done++;

            // Update UI after each lora
            const pct = Math.round((done / total) * 100);
            progressFill.style.width = pct + "%";
            updateStatusBar();
            applyFilters();
        }

        progressBar.style.display = "none";
        isBackgroundCaching = false;
        shouldStopCaching = false;
        updateStatusBar();
        applyFilters();
    }

    fetchAllBtn.addEventListener("click", () => startBackgroundCaching());

    // ===== CONTEXT MENU & IMAGE DOWNLOAD =====
    async function downloadImagesForLora(loraName, imagesToDownload) {
        console.log(LOG_PREFIX, "Downloading images for:", loraName);
        let downloaded = 0;
        const updated = [];

        for (const img of imagesToDownload) {
            if (img.localFile) {
                updated.push(img);
                continue;
            }
            try {
                const url = `/kelajit/civitai/download-image?url=${encodeURIComponent(img.url)}`;
                const resp = await fetch(url);
                if (!resp.ok) {
                    updated.push(img);
                    continue;
                }

                const blob = await resp.blob();
                const ext = blob.type === "image/jpeg" ? ".jpg"
                    : blob.type === "image/webp" ? ".webp"
                    : blob.type === "video/mp4" ? ".mp4"
                    : ".png";
                const name = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}${ext}`;
                const filename = await saveLoraImage(loraName, blob, name);

                if (filename) {
                    img.localFile = `${loraName}/${filename}`;
                    downloaded++;
                }
            } catch (e) {
                console.warn(LOG_PREFIX, "Failed to download image:", e);
            }
            updated.push(img);
        }

        const cached = await loadLoraCache(loraName, false);
        if (cached) {
            cached.images = cached.images.map(orig => {
                const u = updated.find(x => x.url === orig.url);
                return u && u.localFile ? { ...orig, localFile: u.localFile } : orig;
            });

            if (!cached.previewImage && downloaded > 0) {
                const firstImage = updated.find(u => {
                    if (!u.localFile) return false;
                    const lower = u.localFile.toLowerCase();
                    return !lower.endsWith('.mp4') && !lower.endsWith('.webm');
                });
                if (firstImage) {
                    cached.previewImage = firstImage.localFile;
                    console.log(LOG_PREFIX, "Set preview image for", loraName, ":", firstImage.localFile);
                }
            }

            await saveLoraCache(loraName, cached);

            const meta = loraIndex.get(loraName) || {};
            meta.images = cached.images || [];
            meta.previewImage = cached.previewImage || "";
            loraIndex.set(loraName, meta);
        }

        console.log(LOG_PREFIX, `Downloaded ${downloaded}/${imagesToDownload.length} images for ${loraName}`);
        return downloaded;
    }

    function showCardContextMenu(x, y, loraName, images) {
        document.querySelectorAll(".kj-card-menu").forEach(m => m.remove());

        const menu = document.createElement("div");
        menu.className = "kj-card-menu";
        menu.style.cssText = "position:fixed;z-index:99999;background:#2a2a2a;border:1px solid #444;border-radius:6px;box-shadow:0 4px 16px rgba(0,0,0,0.8);padding:4px 0;min-width:180px;";

        const meta = loraIndex.get(loraName) || {};

        // View on Civitai
        if (meta.civitai) {
            const civItem = document.createElement("div");
            civItem.textContent = "Посмотреть на Civitai";
            civItem.style.cssText = "padding:8px 12px;font-size:0.85rem;color:#4a9eff;cursor:pointer;";
            civItem.addEventListener("mouseenter", () => civItem.style.background = "#3a3a3a");
            civItem.addEventListener("mouseleave", () => civItem.style.background = "");
            civItem.addEventListener("click", () => {
                window.open(meta.civitai, "_blank");
                menu.remove();
            });
            menu.appendChild(civItem);

            const sep = document.createElement("div");
            sep.style.cssText = "border-top:1px solid #444;margin:4px 0;";
            menu.appendChild(sep);
        }

        // Download Images
        const missing = images.filter(img => !img.localFile);
        const item = document.createElement("div");
        item.textContent = "Download Images";
        item.style.cssText = `padding:8px 12px;font-size:0.85rem;color:${missing.length ? "#ddd" : "#666"};cursor:${missing.length ? "pointer" : "default"};`;

        if (missing.length) {
            item.addEventListener("mouseenter", () => item.style.background = "#3a3a3a");
            item.addEventListener("mouseleave", () => item.style.background = "");
            item.addEventListener("click", async () => {
                menu.remove();
                await downloadImagesForLora(loraName, missing);
                applyFilters();
            });
        }

        menu.appendChild(item);
        menu.style.left = Math.min(x, window.innerWidth - 200) + "px";
        menu.style.top = Math.min(y, window.innerHeight - 80) + "px";
        document.body.appendChild(menu);

        setTimeout(() => {
            const handler = (e) => {
                if (!menu.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener("click", handler);
                }
            };
            document.addEventListener("click", handler);
        }, 0);
    }

    // ===== SEARCH SETTINGS DROPDOWN =====
    searchSettingsBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        createDropdown(searchSettingsBtn, (dd) => {
            const items = [
                { key: "byName", label: "Name" },
                { key: "byDescription", label: "Description" },
                { key: "byTags", label: "Tags" },
                { key: "byTriggers", label: "Triggers" }
            ];

            items.forEach(item => {
                const label = document.createElement("label");
                label.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;color:#ddd;padding:4px 0;";

                const cb = document.createElement("input");
                cb.type = "checkbox";
                cb.checked = searchSettings[item.key];
                cb.style.cssText = "width:16px;height:16px;cursor:pointer;accent-color:#4a9eff;";

                cb.addEventListener("change", () => {
                    searchSettings[item.key] = cb.checked;
                    applyFilters();
                });

                const span = document.createElement("span");
                span.textContent = item.label;

                label.append(cb, span);
                dd.appendChild(label);
            });
        });
    });

    // ===== FILTER DROPDOWN =====
    filterBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        createDropdown(filterBtn, (dd) => {
            const bmTitle = document.createElement("div");
            bmTitle.textContent = "Base Model";
            bmTitle.style.cssText = "font-size:0.75rem;color:#888;font-weight:600;margin-bottom:4px;text-transform:uppercase;";
            dd.appendChild(bmTitle);

            const bmOptions = ["all", ...Array.from(baseModels).sort()];
            bmOptions.forEach(model => {
                const label = document.createElement("label");
                label.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;color:#ddd;padding:3px 0 3px 8px;";

                const radio = document.createElement("input");
                radio.type = "radio";
                radio.name = "kj_basemodel";
                radio.value = model;
                radio.checked = filters.baseModel === model;
                radio.style.cssText = "width:14px;height:14px;cursor:pointer;accent-color:#4a9eff;";

                radio.addEventListener("change", () => {
                    if (radio.checked) {
                        filters.baseModel = model;
                        applyFilters();
                    }
                });

                const span = document.createElement("span");
                span.textContent = model === "all" ? "All" : model;

                label.append(radio, span);
                dd.appendChild(label);
            });

            const hr = document.createElement("div");
            hr.style.cssText = "border-top:1px solid #444;margin:8px 0;";
            dd.appendChild(hr);

            const nsfwTitle = document.createElement("div");
            nsfwTitle.textContent = "NSFW Level";
            nsfwTitle.style.cssText = "font-size:0.75rem;color:#888;font-weight:600;margin-bottom:4px;text-transform:uppercase;";
            dd.appendChild(nsfwTitle);

            const nsfwOptions = [
                { val: "all", label: "All" },
                { val: "sfw", label: "SFW" },
                { val: "nsfw", label: "NSFW" }
            ];

            nsfwOptions.forEach(opt => {
                const label = document.createElement("label");
                label.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;color:#ddd;padding:3px 0 3px 8px;";

                const radio = document.createElement("input");
                radio.type = "radio";
                radio.name = "kj_nsfw";
                radio.value = opt.val;
                radio.checked = filters.nsfw === opt.val;
                radio.style.cssText = "width:14px;height:14px;cursor:pointer;accent-color:#4a9eff;";

                radio.addEventListener("change", () => {
                    if (radio.checked) {
                        filters.nsfw = opt.val;
                        applyFilters();
                    }
                });

                const span = document.createElement("span");
                span.textContent = opt.label;

                label.append(radio, span);
                dd.appendChild(label);
            });
        });
    });

    // ===== SORT DROPDOWN =====
    sortBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        createDropdown(sortBtn, (dd) => {
            const sortOptions = [
                { val: "name", label: "Name" },
                { val: "downloads", label: "Downloads" },
                { val: "likes", label: "Likes" },
                { val: "date", label: "Date Added" }
            ];

            sortOptions.forEach(opt => {
                const label = document.createElement("label");
                label.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;color:#ddd;padding:4px 0;";

                const radio = document.createElement("input");
                radio.type = "radio";
                radio.name = "kj_sort";
                radio.value = opt.val;
                radio.checked = sortSettings.by === opt.val;
                radio.style.cssText = "width:14px;height:14px;cursor:pointer;accent-color:#4a9eff;";

                radio.addEventListener("change", () => {
                    if (radio.checked) {
                        sortSettings.by = opt.val;
                        applyFilters();
                    }
                });

                const span = document.createElement("span");
                span.textContent = opt.label;

                label.append(radio, span);
                dd.appendChild(label);
            });

            const hr = document.createElement("div");
            hr.style.cssText = "border-top:1px solid #444;margin:8px 0;";
            dd.appendChild(hr);

            const revLabel = document.createElement("label");
            revLabel.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;color:#ddd;padding:4px 0;";

            const revCb = document.createElement("input");
            revCb.type = "checkbox";
            revCb.checked = sortSettings.reverse;
            revCb.style.cssText = "width:16px;height:16px;cursor:pointer;accent-color:#4a9eff;";

            revCb.addEventListener("change", () => {
                sortSettings.reverse = revCb.checked;
                applyFilters();
            });

            const revSpan = document.createElement("span");
            revSpan.textContent = "Reverse order";

            revLabel.append(revCb, revSpan);
            dd.appendChild(revLabel);
        });
    });

    // ===== RESET =====
    resetBtn.addEventListener("click", () => {
        searchInput.value = "";
        searchSettings.byName = true;
        searchSettings.byDescription = true;
        searchSettings.byTags = true;
        searchSettings.byTriggers = true;
        filters.baseModel = "all";
        filters.nsfw = "all";
        sortSettings.by = "name";
        sortSettings.reverse = false;
        applyFilters();
    });

    // ===== BUILD INDEX (TWO-PHASE) =====
    async function buildIndex() {
        // Phase 1: Instant list — only check local disk cache, NO Civitai calls
        grid.innerHTML = '<div style="color:#666;text-align:center;padding:40px;grid-column:1/-1;font-size:0.85rem;">Loading list...</div>';
        localLoras = await fetchLocalLoras();
        baseModels.clear();
        loraIndex.clear();

        for (const name of localLoras) {
            const cached = await loadLoraCache(name, false); // autoFetch = false — fast local only
            if (cached) {
                const meta = {
                    baseModel: cached.baseModel || "Unknown",
                    description: cached.description || cached.additionalNote || "",
                    tags: cached.tags || [],
                    triggers: cached.triggers || cached.trainedWords || cached.triggersForFlow || [],
                    downloadCount: cached.downloadCount || 0,
                    thumbsUpCount: cached.thumbsUpCount || 0,
                    createdAt: cached.createdAt || 0,
                    nsfwLevel: cached.nsfwLevel || 0,
                    images: cached.images || [],
                    previewImage: cached.previewImage || "",
                    civitai: cached.civitai || ""
                };
                loraIndex.set(name, meta);
                if (meta.baseModel && meta.baseModel !== "Unknown") baseModels.add(meta.baseModel);
            } else {
                loraIndex.set(name, {
                    baseModel: "Unknown",
                    description: "",
                    tags: [],
                    triggers: [],
                    downloadCount: 0,
                    thumbsUpCount: 0,
                    createdAt: 0,
                    nsfwLevel: 0,
                    images: [],
                    previewImage: "",
                    civitai: ""
                });
            }
        }

        console.log(LOG_PREFIX, "Phase 1 complete. Total:", localLoras.length,
            "| Cached:", localLoras.filter(n => (loraIndex.get(n)?.baseModel || "Unknown") !== "Unknown").length);

        updateStatusBar();
        applyFilters();

        // Phase 2 (optional): if you want to auto-start background cache, uncomment:
        // startBackgroundCaching();
    }

    // ===== APPLY FILTERS =====
    function applyFilters() {
        const q = searchInput.value.toLowerCase().trim();

        let items = localLoras.filter(name => {
            const meta = loraIndex.get(name) || {};

            if (q) {
                const queryLower = q.toLowerCase();
                let matched = false;

                if (searchSettings.byName && name.toLowerCase().includes(queryLower)) matched = true;
                if (!matched && searchSettings.byDescription && meta.description && meta.description.toLowerCase().includes(queryLower)) matched = true;
                if (!matched && searchSettings.byTags && meta.tags && meta.tags.some(t => t.toLowerCase().includes(queryLower))) matched = true;
                if (!matched && searchSettings.byTriggers && meta.triggers && meta.triggers.some(t => t.toLowerCase().includes(queryLower))) matched = true;

                if (!matched) return false;
            }

            if (filters.baseModel !== "all" && meta.baseModel !== filters.baseModel) return false;

            if (filters.nsfw !== "all") {
                const isNsfw = (meta.nsfwLevel || 0) > 3;
                if (filters.nsfw === "sfw" && isNsfw) return false;
                if (filters.nsfw === "nsfw" && !isNsfw) return false;
            }

            return true;
        });

        items.sort((a, b) => {
            const ma = loraIndex.get(a) || {};
            const mb = loraIndex.get(b) || {};
            let cmp = 0;

            switch (sortSettings.by) {
                case "name": cmp = a.localeCompare(b); break;
                case "downloads": cmp = (mb.downloadCount || 0) - (ma.downloadCount || 0); break;
                case "likes": cmp = (mb.thumbsUpCount || 0) - (ma.thumbsUpCount || 0); break;
                case "date": cmp = (ma.createdAt || 0) - (mb.createdAt || 0); break;
            }

            return sortSettings.reverse ? -cmp : cmp;
        });

        console.log(LOG_PREFIX, "Result:", items.length, "items | sorted by:", sortSettings.by, sortSettings.reverse ? "(reversed)" : "");
        renderGrid(items);
        updateIndicators();

        // Update footer
        const total = localLoras.length;
        const cached = localLoras.filter(n => {
            const m = loraIndex.get(n);
            return m && m.baseModel !== "Unknown";
        }).length;
        footer.textContent = `Total: ${total} | Filtered: ${items.length} | Cached: ${cached}`;
        
    }

    function renderGrid(items) {
        grid.innerHTML = "";

        if (items.length === 0) {
            grid.innerHTML = '<div style="color:#666;text-align:center;padding:40px;grid-column:1/-1;font-size:0.85rem;">No LoRAs found</div>';
            return;
        }

        items.forEach(name => {
            const card = document.createElement("div");
            card.style.cssText = "background:#252525;border-radius:8px;overflow:hidden;cursor:pointer;transition:transform 0.1s;position:relative;";

            const thumb = document.createElement("div");
            thumb.style.cssText = "aspect-ratio:1;background:#1e1e1e;display:flex;align-items:center;justify-content:center;font-size:2rem;position:relative;overflow:hidden;";

            const info = loraIndex.get(name) || {};
            const isCached = info.baseModel !== "Unknown";

            // Preview image from cache
            let previewUrl = "";
            if (info.previewImage) {
                previewUrl = `/kelajit/view?filename=${encodeURIComponent(info.previewImage)}`;
            } else if (info.images && info.images.length > 0) {
                const firstLocal = info.images.find(img => {
                    if (!img.localFile) return false;
                    const lower = img.localFile.toLowerCase();
                    return !lower.endsWith('.mp4') && !lower.endsWith('.webm');
                });
                if (firstLocal) {
                    previewUrl = `/kelajit/view?filename=${encodeURIComponent(firstLocal.localFile)}`;
                }
            }

            if (previewUrl) {
                const img = document.createElement("img");
                img.src = previewUrl;
                img.style.cssText = "width:100%;height:100%;object-fit:cover;";
                img.draggable = false;
                thumb.appendChild(img);
            } else {
                thumb.textContent = isCached ? "🧠" : "❓";
            }

            // Menu button — appears on hover
            const imgs = info.images || [];
            const menuBtn = document.createElement("button");
            menuBtn.innerHTML = "⋮";
            menuBtn.title = "Options";
            menuBtn.style.cssText = "position:absolute;top:6px;right:6px;width:28px;height:28px;background:rgba(30,30,30,0.85);color:#ddd;border:1px solid #444;border-radius:6px;cursor:pointer;font-size:1.2rem;line-height:1;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity 0.15s;z-index:2;";
            card.addEventListener("mouseenter", () => { card.style.transform = "scale(1.02)"; menuBtn.style.opacity = "1"; });
            card.addEventListener("mouseleave", () => { card.style.transform = "scale(1)"; menuBtn.style.opacity = "0"; });

            menuBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                showCardContextMenu(e.clientX, e.clientY, name, imgs);
            });

            thumb.appendChild(menuBtn);

            // Action buttons panel (appears on hover)
            const missingImages = imgs.filter(img => !img.localFile);
            const hasCivitai = !!info.civitai;
            const showActions = !isCached || missingImages.length > 0 || hasCivitai;

            if (showActions) {
                const actionsPanel = document.createElement("div");
                actionsPanel.style.cssText = "position:absolute;bottom:6px;left:6px;right:6px;display:flex;gap:6px;justify-content:center;opacity:0;transition:opacity 0.15s;z-index:2;";

                // Fetch button (uncached only)
                if (!isCached) {
                    const fetchBtn = document.createElement("button");
                    fetchBtn.textContent = "Fetch";
                    fetchBtn.style.cssText = "padding:4px 10px;background:#2a5a7a;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:0.7rem;";
                    fetchBtn.addEventListener("click", async (e) => {
                        e.stopPropagation();
                        fetchBtn.textContent = "...";
                        await cacheSingleLora(name);
                        updateStatusBar();
                        applyFilters();
                    });
                    actionsPanel.appendChild(fetchBtn);
                }

                // Civitai link button
                if (hasCivitai) {
                    const civBtn = document.createElement("button");
                    civBtn.innerHTML = "🔗";
                    civBtn.title = "Open on Civitai";
                    civBtn.style.cssText = "padding:4px 8px;background:rgba(30,30,30,0.85);color:#4a9eff;border:1px solid #444;border-radius:4px;cursor:pointer;font-size:0.8rem;";
                    civBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        window.open(info.civitai, "_blank");
                    });
                    actionsPanel.appendChild(civBtn);
                }

                // Download images button
                if (missingImages.length > 0) {
                    const dlBtn = document.createElement("button");
                    dlBtn.innerHTML = `⬇ ${missingImages.length}`;
                    dlBtn.title = "Download images";
                    dlBtn.style.cssText = "padding:4px 8px;background:rgba(30,30,30,0.85);color:#ddd;border:1px solid #444;border-radius:4px;cursor:pointer;font-size:0.7rem;";
                    dlBtn.addEventListener("click", async (e) => {
                        e.stopPropagation();
                        dlBtn.textContent = "...";
                        await downloadImagesForLora(name, missingImages);
                        applyFilters();
                    });
                    actionsPanel.appendChild(dlBtn);
                }

                card.addEventListener("mouseenter", () => actionsPanel.style.opacity = "1");
                card.addEventListener("mouseleave", () => actionsPanel.style.opacity = "0");
                thumb.appendChild(actionsPanel);
            }

            const metaDiv = document.createElement("div");
            metaDiv.style.cssText = "padding:8px;";

            const displayName = name.split(/[\\/]/).pop();
            const title = document.createElement("div");
            title.textContent = displayName;
            title.style.cssText = "font-size:0.8rem;color:#ddd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";

            const sub = document.createElement("div");
            sub.textContent = isCached ? (info.baseModel || "") : "Not cached";
            sub.style.cssText = `font-size:0.7rem;color:${isCached ? "#888" : "#ff6b6b"};margin-top:2px;`;

            // Stats line (only for cached)
            const stats = document.createElement("div");
            const parts = [];
            if (isCached) {
                if (info.downloadCount) parts.push(`⬇ ${info.downloadCount.toLocaleString()}`);
                if (info.thumbsUpCount) parts.push(`👍 ${info.thumbsUpCount.toLocaleString()}`);
                if (info.nsfwLevel > 3) parts.push("🔞");
                if (info.createdAt) {
                    const d = new Date(info.createdAt);
                    parts.push(`📅 ${d.toLocaleDateString()}`);
                }
            }
            stats.textContent = parts.join("  ");
            stats.style.cssText = "font-size:0.65rem;color:#666;margin-top:4px;";

            metaDiv.append(title, sub, stats);
            card.append(thumb, metaDiv);

            // Send to node on left click (only cached loras have valid metadata)
            card.addEventListener("click", () => {
                if (!app?.graph) return;
                const nodes = app.graph._nodes.filter(n => n.type === "KelaJit_LoraLoader");
                if (nodes.length === 0) {
                    app.showAlert?.("KelaJit_LoraLoader not found!");
                    return;
                }
                const node = nodes[0];
                const widget = node.widgets?.find(w => w.name === "lora_name" || w.type === "combo");
                if (widget) {
                    widget.value = name;
                    node.setDirtyCanvas(true, true);
                }
            });

            card.addEventListener("contextmenu", (e) => {
                e.preventDefault();
                showCardContextMenu(e.clientX, e.clientY, name, imgs);
            });

            grid.appendChild(card);
        });
    }

    searchInput.addEventListener("input", applyFilters);
    buildIndex();
}

console.log(LOG_PREFIX, "Script loaded");

app.registerExtension({
    name: "KelaJit.LorasBrowser",
    async setup() {
        const tryRegister = () => {
            if (app.extensionManager?.registerSidebarTab) {
                app.extensionManager.registerSidebarTab({
                    id: "kelajit_loras_tab",
                    icon: "pi pi-star",
                    title: "Loras",
                    tooltip: "KelaJit Loras Browser",
                    type: "custom",
                    render: (el) => createLorasBrowserUI(el)
                });
                console.log(LOG_PREFIX, "Registered");
                return true;
            }
            return false;
        };

        if (tryRegister()) return;

        let attempts = 0;
        const interval = setInterval(() => {
            attempts++;
            if (tryRegister()) {
                clearInterval(interval);
            } else if (attempts > 30) {
                clearInterval(interval);
                console.log(LOG_PREFIX, "Failed to register");
            }
        }, 300);
    }
});