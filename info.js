/**
 * info.js
 * 全国亜住所検索システム - 詳細情報生成モジュール (テキスト出力特化版)
 */

class SubAddressInfoGenerator {
    constructor() {
        // 定数データを空にする
        this.FOUND_METHODS = [];
        this.PROTOCOLS = [];
        this.GREEK_LETTERS = ["α", "β", "γ", "δ", "ε", "ζ", "η", "θ", "ι", "κ", "λ", "μ"];
        
        this.WAVEFORMS = ["順行", "逆行", "反転", "発散", "解消", "吸収", "中的", "不明"];
        this.OCCUPANTS_NORMAL = ["民間", "準民間", "私有", "公的機関"];
        this.OCCUPANTS_ABNORMAL = ["未登録", "協力体", "非的協力体", "未使用", "不明", "幽体", "ST", "Fogetten Things"];
        
        this.initPromise = null;
    }

    /**
     * 外部ファイルをfetchして定数を埋める
     */
    async init() {
        if (this.initPromise) return this.initPromise;

        this.initPromise = (async () => {
            try {
                const [foundRes, protoRes] = await Promise.all([
                    fetch('./asset/found.txt'),
                    fetch('./asset/protocol.txt')
                ]);

                if (!foundRes.ok || !protoRes.ok) throw new Error("Assets not found");

                const foundText = await foundRes.text();
                const protoText = await protoRes.text();

                this.FOUND_METHODS = foundText.split(/\r?\n/).filter(line => line.trim());
                this.PROTOCOLS = protoText.split(/\r?\n/).filter(line => line.trim());
            } catch (err) {
                console.error("Fetch error:", err);
                this.FOUND_METHODS = ["不明な発見方法"];
                this.PROTOCOLS = ["Unknown-Protocol"];
            }
        })();

        return this.initPromise;
    }

    /**
     * ハッシュ生成 (SHA-256)
     */
    async calculateMD5(message) {
        const msgUint8 = new TextEncoder().encode(message);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * 正規分布乱数生成
     */
    randomNormal(randomFn, mean, stdDev) {
        let u = 0, v = 0;
        while(u === 0) u = randomFn();
        while(v === 0) v = randomFn();
        return mean + stdDev * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    }

    /**
     * シード付き乱数生成器
     */
    createRandomGenerator(seed) {
        let state = seed;
        const a = 1664525n;
        const c = 1013904223n;
        const m = 2n ** 32n;

        return function() {
            state = (a * state + c) % m;
            return Number(state) / Number(m);
        };
    }

    /**
     * 詳細情報を生成するメイン関数
     */
    async generateDetail(rowData) {
        await this.init();

        // シード生成
        const rowString = JSON.stringify(rowData);
        const hex = await this.calculateMD5(rowString);
        const B = BigInt('0x' + hex);
        const A = BigInt(B.toString(2).length);
        const C = (B + A - 1n) / A;
        const rng = this.createRandomGenerator(C);
        
        // --- データ生成開始 ---

        const waveform = this.WAVEFORMS[Math.floor(rng() * this.WAVEFORMS.length)];
        
        let knotBase = this.randomNormal(rng, 0, 200); 
        if (rng() < 0.05) knotBase *= 10;
        const knot = Math.floor(knotBase);

        const timeRatioN = Math.pow(10, (rng() * 4) - 2).toFixed(4);
        const timeDistortion = `1: ${timeRatioN}`; // 見やすく修正

        // 温度生成
        let temp = this.randomNormal(rng, 15, 20);
        if (temp < -293) temp = -293;
        if (temp > 1000) temp = 1000;
        const avgTemp = parseFloat(temp.toFixed(1));

        // 位置情報の生成ロジック（修正済み）
        let baseLat, baseLng;

        if (avgTemp < -20) {
            baseLat = 62.0; baseLng = 129.7;
        } else if (avgTemp < 5) {
            if (rng() > 0.5) {
                baseLat = 43.0; baseLng = 141.3;
            } else {
                baseLat = 60.1; baseLng = 24.9;
            }
        } else if (avgTemp > 35) {
            if (rng() > 0.5) {
                 baseLat = 36.4; baseLng = -116.8;
            } else {
                 baseLat = 25.2; baseLng = 55.2;
            }
        } else {
            baseLat = 35.6; baseLng = 139.7;
        }

        const finalLat = baseLat + (rng() - 0.5) * 0.2; 
        const finalLng = baseLng + (rng() - 0.5) * 0.2;
        const locationStr = `${finalLat.toFixed(6)}, ${finalLng.toFixed(6)}`;

        const packetLossRaw = Math.pow(rng(), 1.0); 
        const packetLoss = (packetLossRaw * 100).toFixed(2);

        // 発見経緯
        const methodIdx = Math.floor(rng() * this.FOUND_METHODS.length);
        const method = this.FOUND_METHODS[methodIdx];
        const greekIdx = Math.floor(rng() * this.GREEK_LETTERS.length);
        const agentNum = Math.floor(rng() * 1000).toString().padStart(3, '0');
        const agent = `${this.GREEK_LETTERS[greekIdx]}#${agentNum}`;
        const protocolIdx = Math.floor(rng() * this.PROTOCOLS.length);
        const protocol = this.PROTOCOLS[protocolIdx];

        const agentDist = (greekIdx * 1000) + parseInt(agentNum, 10);
        const maxDist = (this.GREEK_LETTERS.length * 1000);
        const credibilityScore = 100 - (
            (methodIdx / this.FOUND_METHODS.length * 30) + 
            (protocolIdx / this.PROTOCOLS.length * 20) + 
            (agentDist / maxDist * 50)
        );
        const credibilityFinal = Math.min(100, Math.max(0, credibilityScore + (rng() * 10 - 5))).toFixed(1);

        // 占有主体
        let occupantsChain = [];
        const isSafeKnot = (knot >= -150 && knot <= 150);
        const isSafeTemp = (avgTemp >= -50 && avgTemp <= 60);
        const isNormalEnv = (isSafeKnot && isSafeTemp);
        
        const rCount = rng();
        let chainCount = 1;
        if (rCount < 0.10) chainCount = 5;
        else if (rCount < 0.25) chainCount = 4;
        else if (rCount < 0.45) chainCount = 3;
        else if (rCount < 0.70) chainCount = 2;
        
        for (let i = 0; i < chainCount; i++) {
            let pool;
            if (isNormalEnv) {
                pool = (rng() < 0.7) ? this.OCCUPANTS_NORMAL : this.OCCUPANTS_ABNORMAL;
            } else {
                pool = (rng() < 0.1) ? this.OCCUPANTS_NORMAL : this.OCCUPANTS_ABNORMAL;
            }
            
            // 連続重複防止ロジック
            let picked = "";
            let retryCount = 0;
            while(retryCount < 10) {
                picked = pool[Math.floor(rng() * pool.length)];
                // 初回はOK、2回目以降は前回と同じならやり直し
                if (i > 0 && picked === occupantsChain[i-1]) {
                    retryCount++;
                    continue;
                }
                break;
            }
            
            occupantsChain.push(picked);
        }

        const transitionRecord = occupantsChain.join(" → ");
        const currentOccupant = occupantsChain[occupantsChain.length - 1];

        // フィルター用に数値データを生で持たせる
        return {
            raw: {
                knot: knot,
                avgTemp: avgTemp,
                occupantHistory: occupantsChain
            },
            seedInfo: {
                hex: hex,
                bitLength: Number(A),
                seedC: C.toString()
            },
            waveform: waveform,
            environment: {
                knot: `${knot}K`,
                timeDistortion: timeDistortion,
                avgTemp: `${avgTemp}℃`,
                location: locationStr,
                packetLoss: `${packetLoss}%`
            },
            discovery: {
                method: method,
                agent: agent,
                protocol: protocol,
                credibility: `${credibilityFinal}%`
            },
            occupant: {
                current: currentOccupant,
                history: transitionRecord
            }
        };
    }
}

if (typeof window !== 'undefined') {
    window.SubAddressInfoGenerator = SubAddressInfoGenerator;
}