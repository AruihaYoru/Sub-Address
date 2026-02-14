self.onmessage = function(e) {
    const { csvText, keyword, targetColIdx, count, layer } = e.data;
    const lines = csvText.split(/\r?\n/);

	// 通常と逆向き
    const forwardChains = {};
    const backwardChains = {};
	
    const sampleRows = [];
    const END_SYMBOL = Symbol('END');
    const START_SYMBOL = Symbol('START');

    lines.forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        const cols = trimmed.split(',').map(c => c.replace(/^"|"$/g, '').trim());
        if (cols.length < 6) return; 
        sampleRows.push(cols);

        cols.forEach((val, colIdx) => {
            if (!forwardChains[colIdx]) forwardChains[colIdx] = {};
            if (!backwardChains[colIdx]) backwardChains[colIdx] = {};
            
            const chars = val.split('');
            const sequence = [START_SYMBOL, ...chars, END_SYMBOL];
            
            for (let i = 0; i < sequence.length - 1; i++) {
                const current = sequence[i];
                const next = sequence[i + 1];

                // 順方向
                if (!forwardChains[colIdx][current]) forwardChains[colIdx][current] = [];
                forwardChains[colIdx][current].push(next);

                // 逆方向
                if (!backwardChains[colIdx][next]) backwardChains[colIdx][next] = [];
                backwardChains[colIdx][next].push(current);
            }
        });
    });

    const results = [];
    const GENERATE_COUNT = count || 50;
    const suffixDb = [...Array(45).fill("県"), ...Array(5).fill("府"), ...Array(2).fill("都"), "道"];

    // レイヤーによるノイズ率の設定
    let noiseLevel = 0.01; // surface
    if (layer === "sub") noiseLevel = 0.08;
    if (layer === "deep") noiseLevel = 0.25;

    // 全文字リスト
    const allChars = Object.keys(forwardChains[5] || {}).filter(k => typeof k === 'string');

    for (let i = 0; i < GENERATE_COUNT; i++) {
        const newRow = [];
        const randomBaseRow = sampleRows[Math.floor(Math.random() * sampleRows.length)];
        let totalBackMatch = 0; 

        for (let colIdx = 0; colIdx < 6; colIdx++) {
            // 強制フォーマット列
            if (colIdx === 0) { // 発見エージェント
                newRow.push(Math.floor(10000 + Math.random() * 90000).toString());
                continue;
            }
            if (colIdx === 1) { // 割当番号
                newRow.push(Math.floor(1000000 + Math.random() * 9000000).toString());
                continue;
            }
            if (colIdx === 2) { // 郵便番号
                newRow.push(`${Math.floor(100 + Math.random() * 900)}-${Math.floor(1000 + Math.random() * 9000)}`);
                continue;
            }

            let generated = "";
            let isTargetCol = (colIdx === targetColIdx);
            let skipReverse = (Math.random() < 0.3); // 3割で順方向生成

            if (isTargetCol && !skipReverse) {
                // --- 逆向きマルコフ生成 (キーワードを末尾に固定) ---
                generated = keyword;
                let current = keyword[0];
                const chain = backwardChains[colIdx];
                const targetLen = randomBaseRow[colIdx].length;
                let backAttempts = 0;
                
                while (generated.length < targetLen && backAttempts < 20) {
                    backAttempts++;
                    let prev;
                    if (Math.random() < noiseLevel && allChars.length > 0) {
                        prev = allChars[Math.floor(Math.random() * allChars.length)];
                    } else {
                        const prevList = chain[current];
                        if (!prevList) break;
                        prev = prevList[Math.floor(Math.random() * prevList.length)];
                    }

                    if (prev === START_SYMBOL) break;
                    generated = prev + generated;
                    current = prev;
                    totalBackMatch++; 
                }
            } else {
                // --- 順方向生成 (都道府県の架空化ロジック含む) ---
                let sourceColIdx = (colIdx === 3 && Math.random() < 0.9) ? (Math.random() < 0.5 ? 4 : 5) : colIdx;
                const chain = forwardChains[sourceColIdx];
                let current = isTargetCol ? keyword[keyword.length - 1] : START_SYMBOL;
                generated = isTargetCol ? keyword : "";
                
                let attempts = 0;
                while (attempts < 50) {
                    attempts++;
                    let next;
                    if (Math.random() < noiseLevel && allChars.length > 0) {
                        next = allChars[Math.floor(Math.random() * allChars.length)];
                    } else {
                        const nextList = chain[current] || chain[START_SYMBOL];
                        if (!nextList) break;
                        next = nextList[Math.floor(Math.random() * nextList.length)];
                    }

                    if (next === END_SYMBOL) break;
                    generated += next;
                    current = next;
                    if (generated.length > 15) break;
                }
            }

            // --- クレンジング処理 ---
            if (colIdx === 3) { // 都道府県
                const m = generated.match(/(.+?)([都道府県市区町村])/);
                if (m) {
                    generated = m[1] + suffixDb[Math.floor(Math.random() * suffixDb.length)];
                } else {
                    generated += suffixDb[Math.floor(Math.random() * suffixDb.length)];
                }
            } else if (colIdx === 4) { // 市区町村
                const m = generated.match(/(.+?)([市区町村])/);
                if (m) {
                    generated = m[0];
                } else {
                    const s = ["市", "区", "町", "村"];
                    generated += s[Math.floor(Math.random() * s.length)];
                }
            }
            newRow.push(generated);
        }
        
        // --- スコア計算（ソート用） ---
        const extraChars = newRow[targetColIdx].replace(keyword, "").length;
        newRow.push(extraChars); // [6]: 余計な文字数
        newRow.push(totalBackMatch); // [7]: 一致の強さ
        results.push(newRow);
    }

    results.sort((a, b) => {
        if (a[6] !== b[6]) return a[6] - b[6];
        return b[7] - a[7];
    });

    // 文字列化して送信
    const finalStrings = results.map(row => row.slice(0, 6).map(v => `"${v}"`).join(','));
    self.postMessage({ type: 'complete', results: finalStrings });
};