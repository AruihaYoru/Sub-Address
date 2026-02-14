document.addEventListener('DOMContentLoaded', () => {
    const generateBtn = document.getElementById('generateBtn');
    const clearBtn = document.getElementById('clearBtn');
    const exportBtn = document.getElementById('exportBtn');
    const searchInput = document.getElementById('searchInput');
    const keywordType = document.getElementById('keywordType'); 
    const countSelect = document.getElementById('countSelect');
    const resultCount = document.getElementById('resultCount');
    const tableHeader = document.getElementById('tableHeader');
    const tableBody = document.getElementById('tableBody');

    const detailPanel = document.getElementById('detailPanel');
    const panelOverlay = document.getElementById('panelOverlay');
    const closePanelBtn = document.getElementById('closePanelBtn');
    const detailContent = document.getElementById('detailContent');

    const copyCsvBtn = document.getElementById('copyCsvBtn');
    const copyZipBtn = document.getElementById('copyZipBtn');
    const copyDetailBtn = document.getElementById('copyDetailBtn');

    const filterToggle = document.getElementById('filterToggle');
    const filterPanel = filterToggle.closest('.filter-panel');

    filterToggle.addEventListener('click', () => {
        filterPanel.classList.toggle('is-collapsed');
    });
	
    let currentDetailData = null;
    let currentRowData = null;
    let toastTimeout = null;

    const infoGenerator = new SubAddressInfoGenerator();

    infoGenerator.init().then(() => {
        console.log("詳細情報モジュールが初期化されました。");
    }).catch(err => {
        console.error("詳細情報モジュールの初期化に失敗しました:", err);
    });

    const worker = new Worker('generator.js');
    let currentResults = [];

    searchInput.addEventListener('input', () => {
        updateBadge();
        toggleButtonsState();
    });
    
    clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        currentResults = [];
        updateBadge();
        tableBody.innerHTML = `<tr><td colspan="6" class="empty-msg">上記の「検索」ボタンをクリックしてください。<br>発見済み亜住所を表示します。</td></tr>`;
        resultCount.textContent = "検索結果：待機中";
        toggleButtonsState();
    });
    
    exportBtn.addEventListener('click', () => {
        if (currentResults.length === 0) return;
        downloadCSV(currentResults);
    });

	generateBtn.addEventListener('click', async () => {
		const keyword = searchInput.value.trim();
		const count = parseInt(countSelect.value, 10);
		const layer = document.getElementById('areaLayer').value;
		const errorDisplay = document.getElementById('errorMessage');

		if (!keyword) {
			errorDisplay.textContent = "警告：検索キーワードが未入力です。照合を開始できません。";
			errorDisplay.style.display = "block";
			return;
		}
		errorDisplay.style.display = "none";

        generateBtn.disabled = true;
        generateBtn.textContent = "全域スキャン中...";
        tableBody.innerHTML = '<tr><td colspan="6" class="empty-msg">データベース照合・詳細フィルタリング実行中...</td></tr>';
        
        exportBtn.disabled = true;
        clearBtn.disabled = true;

        try {
            const response = await fetch('./data.csv');
            if (!response.ok) throw new Error('DB接続エラー: data.csvが見つかりません');
            const csvText = await response.text();
            
            let targetColIdx = 5; 
            if (keyword.match(/(都|道|府|県)$/)) targetColIdx = 3;
            else if (keyword.match(/(市|区|町|村)$/)) targetColIdx = 4;
			worker.postMessage({ csvText, keyword, targetColIdx, count, layer });
        } catch (error) {
            tableBody.innerHTML = `<tr><td colspan="6" class="empty-msg">${error.message}</td></tr>`;
            generateBtn.disabled = false;
            generateBtn.textContent = "検索";
            clearBtn.disabled = false;
        }
    });

    worker.onmessage = async function(e) {
        if (e.data.type === 'complete') {
            const rawResults = e.data.results;
            resultCount.textContent = "検索結果：フィルタリング処理中...";
            
            const filteredResults = [];
            for (const rowString of rawResults) {
                const cols = rowString.split(',').map(c => c.replace(/^"|"$/g, ''));
                const rowData = {
                    uuid: cols[0], number: cols[1], zip: cols[2],
                    prefecture: cols[3], city: cols[4], town: cols[5]
                };
                const details = await infoGenerator.generateDetail(rowData);
                if (checkFilter(details)) {
                    filteredResults.push(rowString);
                }
            }
            
            currentResults = filteredResults;
            renderTable(currentResults);
            
            generateBtn.disabled = false;
            generateBtn.textContent = "検索";
            resultCount.textContent = `検索結果：${currentResults.length}件表示 (除外: ${rawResults.length - currentResults.length}件)`;
            
            toggleButtonsState();
        }
    };

    function checkFilter(details) {
        const logicMode = document.getElementById('logicMode').value;
        
        const knotMin = parseFloat(document.getElementById('knotMin').value);
        const knotMax = parseFloat(document.getElementById('knotMax').value);
        const tempMin = parseFloat(document.getElementById('tempMin').value);
        const tempMax = parseFloat(document.getElementById('tempMax').value);
        
        const occupantCheckboxes = document.querySelectorAll('#occupantChecks input:checked');
        const selectedOccupants = Array.from(occupantCheckboxes).map(cb => cb.value);
        const occupantTarget = document.querySelector('input[name="occupantTarget"]:checked').value;
        const occupantLogic = document.getElementById('occupantLogic').value;

        let isKnotActive = !isNaN(knotMin) || !isNaN(knotMax);
        let knotMatch = true;
        if (isKnotActive) {
            const k = details.raw.knot;
            knotMatch = (isNaN(knotMin) || k >= knotMin) && (isNaN(knotMax) || k <= knotMax);
        }

        let isTempActive = !isNaN(tempMin) || !isNaN(tempMax);
        let tempMatch = true;
        if (isTempActive) {
            const t = details.raw.avgTemp;
            tempMatch = (isNaN(tempMin) || t >= tempMin) && (isNaN(tempMax) || t <= tempMax);
        }

        let isOccActive = selectedOccupants.length > 0;
        let occMatch = true;
        if (isOccActive) {
            const history = details.raw.occupantHistory;
            const searchPool = occupantTarget === 'current' ? [history[history.length - 1]] : history;
            
            if (occupantLogic === 'AND') {
                occMatch = selectedOccupants.every(so => searchPool.includes(so));
            } else { // OR
                occMatch = selectedOccupants.some(so => searchPool.includes(so));
            }
        }

        const activeFilters = [];
        if (isKnotActive) activeFilters.push(knotMatch);
        if (isTempActive) activeFilters.push(tempMatch);
        if (isOccActive) activeFilters.push(occMatch);
        
        if (activeFilters.length === 0) return true;

        if (logicMode === 'AND') {
            return activeFilters.every(r => r === true);
        } else if (logicMode === 'OR') {
            return activeFilters.some(r => r === true);
        } else if (logicMode === 'XOR') {
            const trueCount = activeFilters.filter(r => r === true).length;
            return trueCount === 1;
        }
        
        return true;
    }
	
    function updateBadge() {
        const val = searchInput.value.trim();
        if (!val) {
            keywordType.textContent = "未入力";
            keywordType.className = "type-badge";
            return;
        }

        let typeText = "";
        let statusClass = "active";

        if (val.match(/[^\u4E00-\u9FFF\u3040-\u309F\u30A0-\u30FF0-9]/)) {
            typeText = "構成素エラー";
            statusClass = "error";
        } else if (val.match(/(都|道|府|県)$/)) {
            typeText = "第1種：都道府県";
        } else if (val.match(/(市|区|町|村)$/)) {
            typeText = "第2種：市区町村";
        } else {
            typeText = "第3種：町域・番地";
        }

        keywordType.textContent = typeText;
        keywordType.className = `type-badge ${statusClass}`;
    }
    function toggleButtonsState() {
        const hasInput = searchInput.value.trim().length > 0;
        const hasResults = currentResults.length > 0;
        clearBtn.disabled = !hasInput && !hasResults;
        exportBtn.disabled = !hasResults;
    }
	function renderTable(results) {
		tableHeader.innerHTML = '';
		tableBody.innerHTML = '';
		if (results.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="empty-msg">条件に一致する亜住所は見つかりませんでした。</td></tr>';
            return;
        }

		const headers = ["自治体UUID", "割当番号", "郵便番号", "都道府県", "市区町村", "町域・番地"];
		headers.forEach(text => {
			const th = document.createElement('th');
			th.textContent = text;
			tableHeader.appendChild(th);
		});
		
		results.forEach(rowString => {
			const tr = document.createElement('tr');
			const cols = rowString.split(',').map(c => c.replace(/^"|"$/g, ''));
			cols.forEach((val) => {
				const td = document.createElement('td');
				td.textContent = val;
				tr.appendChild(td);
			});
			tableBody.appendChild(tr);
		});
	}

    tableBody.addEventListener('click', async (e) => {
        const tr = e.target.closest('tr');
        if (!tr || tr.querySelector('.empty-msg')) return;

        detailPanel.classList.add('is-open');
        detailContent.innerHTML = '<div class="loader">詳細情報を検索中...</div>';

        const cells = tr.querySelectorAll('td');
        const rowData = {
            uuid: cells[0].textContent,
            number: cells[1].textContent,
            zip: cells[2].textContent,
            prefecture: cells[3].textContent,
            city: cells[4].textContent,
            town: cells[5].textContent,
        };
        
        currentRowData = rowData;

        try {
            const details = await infoGenerator.generateDetail(rowData);
            currentDetailData = details;
            renderDetails(details, rowData);
        } catch (error) {
            console.error('詳細情報の取得に失敗:', error);
            detailContent.innerHTML = '<p class="error-msg">エラー：詳細情報の取得に失敗しました。</p>';
        }
    });

    function closePanel() {
        detailPanel.classList.remove('is-open');
    }
    closePanelBtn.addEventListener('click', closePanel);
    panelOverlay.addEventListener('click', closePanel);

    // Copy の過去形はCopied
    function showToast(message) {
        const toast = document.getElementById('toast-notification');
        const toastMessage = document.getElementById('toast-message');
        
        if (toastTimeout) clearTimeout(toastTimeout);
        
        toastMessage.textContent = message;
        toast.classList.add('show');
        
        toastTimeout = setTimeout(() => {
            toast.classList.remove('show');
        }, 2500);
    }

    async function copyToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
            showToast("クリップボードにコピーしました");
        } catch (err) {
            console.error('コピー失敗', err);
            showToast("コピーに失敗しました");
        }
    }

    copyCsvBtn.addEventListener('click', () => {
        if (!currentRowData) return;
        const headers = ["自治体UUID", "割当番号", "郵便番号", "都道府県", "市区町村", "町域・番地"];
        const headerLine = headers.map(h => `"${h}"`).join(',');
        const dataLine = Object.values(currentRowData).map(v => `"${v}"`).join(',');
        copyToClipboard(headerLine + "\n" + dataLine);
    });


    copyZipBtn.addEventListener('click', () => {
        if (!currentRowData) return;
        const fullAddressLine = `${currentRowData.prefecture} ${currentRowData.city} ${currentRowData.town} ${currentRowData.zip}`;
        copyToClipboard(fullAddressLine);
    });

    copyDetailBtn.addEventListener('click', () => {
        if (!currentDetailData || !currentRowData) return;
        const d = currentDetailData;
        const r = currentRowData;

        // CSVの値を安全にエスケープ
        const quoteCsv = (val) => {
            const str = String(val);
            if (/[",\n\r]/.test(str)) {
                return `"${str.replace(/"/g, '""')}"`;
            }
            return str;
        };

        const headers = [
            "亜住所", "自治体UUID", "郵便番号", "観測波形", "Knot値", "時間軸歪曲",
            "平均気温", "推定座標", "パケットロス", "発見方法", "発見エージェント",
            "使用プロトコル", "信憑性", "現在", "遷移記録"
        ];

        const data = [
            `${r.prefecture}${r.city}${r.town}`,
            r.uuid,
            r.zip,
            d.waveform,
            d.environment.knot,
            d.environment.timeDistortion,
            d.environment.avgTemp,
            d.environment.location,
            d.environment.packetLoss,
            d.discovery.method,
            d.discovery.agent,
            d.discovery.protocol,
            d.discovery.credibility,
            d.occupant.current,
            d.occupant.history
        ];

        const headerLine = headers.join(',');
        const dataLine = data.map(quoteCsv).join(',');

        const csvText = headerLine + '\n' + dataLine;
        copyToClipboard(csvText);
    });

    function renderDetails(details, rowData) {
        const { seedInfo, waveform, environment, discovery, occupant } = details;
        const fullAddress = `${rowData.prefecture}${rowData.city}${rowData.town}`;
		
        const html = `
            <div class="detail-section">
                <h3>亜住所: ${fullAddress}</h3>
                <div class="detail-item">
                    <span class="detail-item-label">自治体UUID:</span>
                    <span class="detail-item-value">${rowData.uuid}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">郵便番号:</span>
                    <span class="detail-item-value">${rowData.zip}</span>
                </div>
            </div>

            <div class="detail-section">
                <h3>観測データ</h3>
                <div class="detail-item">
                    <span class="detail-item-label">観測波形:</span>
                    <span class="detail-item-value">${waveform}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">Knot値:</span>
                    <span class="detail-item-value">${environment.knot}</span>
                </div>
                 <div class="detail-item">
                    <span class="detail-item-label">時間軸歪曲:</span>
                    <span class="detail-item-value">${environment.timeDistortion}</span>
                </div>
            </div>
            
            <div class="detail-section">
                <h3>環境情報</h3>
                <div class="detail-item">
                    <span class="detail-item-label">平均気温:</span>
                    <span class="detail-item-value">${environment.avgTemp}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">推定座標:</span>
                    <span class="detail-item-value">${environment.location}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">パケットロス:</span>
                    <span class="detail-item-value">${environment.packetLoss}</span>
                </div>
            </div>

            <div class="detail-section">
                <h3>発見経緯</h3>
                <div class="detail-item">
                    <span class="detail-item-label">発見方法:</span>
                    <span class="detail-item-value">${discovery.method}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">発見エージェント:</span>
                    <span class="detail-item-value">${discovery.agent}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">使用プロトコル:</span>
                    <span class="detail-item-value">${discovery.protocol}</span>
                </div>
                 <div class="detail-item">
                    <span class="detail-item-label">信憑性:</span>
                    <span class="detail-item-value">${discovery.credibility}</span>
                </div>
            </div>

            <div class="detail-section">
                <h3>占有主体</h3>
                 <div class="detail-item">
                    <span class="detail-item-label">現在:</span>
                    <span class="detail-item-value">${occupant.current}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-item-label">遷移記録:</span>
                    <span class="detail-item-value">${occupant.history}</span>
                </div>
            </div>
        `;
        detailContent.innerHTML = html;
    }
});