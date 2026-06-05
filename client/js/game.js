class CyberHackerGame {
    constructor() {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.nodes = [];
        this.links = [];
        this.activeLinks = [];
        this.currentLevel = null;
        this.isDragging = false;
        this.dragStart = null;
        this.dragEnd = null;
        this.selectedNode = null;
        this.hackedNodes = new Set();
        this.gameState = 'menu';
        this.score = 0;
        this.coins = 0;
        this.timer = 0;
        this.ws = null;
        this.particles = [];
        this.initialized = false;
        
        this.init();
    }

    init() {
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
        this.setupEventListeners();
        this.connectWebSocket();
        this.loadLevels();
    }

    resizeCanvas() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }

    setupEventListeners() {
        this.canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.onMouseMove(e));
        this.canvas.addEventListener('mouseup', (e) => this.onMouseUp(e));
        this.canvas.addEventListener('touchstart', (e) => this.onTouchStart(e));
        this.canvas.addEventListener('touchmove', (e) => this.onTouchMove(e));
        this.canvas.addEventListener('touchend', (e) => this.onTouchEnd(e));
    }

    connectWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.hostname}:8080`;
        
        try {
            this.ws = new WebSocket(wsUrl);
            
            this.ws.onopen = () => {
                console.log('WebSocket connected');
                this.sendToServer({ type: 'PLAYER_JOIN', playerId: this.getPlayerId() });
            };

            this.ws.onmessage = (event) => {
                const data = JSON.parse(event.data);
                this.handleServerMessage(data);
            };

            this.ws.onclose = () => {
                console.log('WebSocket disconnected, retrying...');
                setTimeout(() => this.connectWebSocket(), 3000);
            };

            this.ws.onerror = (error) => {
                console.log('WebSocket error, using local mode');
            };
        } catch (e) {
            console.log('Running in local mode');
        }
    }

    getPlayerId() {
        let playerId = localStorage.getItem('playerId');
        if (!playerId) {
            playerId = 'player_' + Math.random().toString(36).substr(2, 9);
            localStorage.setItem('playerId', playerId);
        }
        return playerId;
    }

    handleServerMessage(data) {
        switch (data.type) {
            case 'PLAYER_STATE':
                this.coins = data.coins || 0;
                this.updateUI();
                break;
            case 'LEVEL_COMPLETE':
                this.onLevelComplete(data);
                break;
            case 'LINK_VERIFIED':
                this.onLinkVerified(data);
                break;
        }
    }

    sendToServer(data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(data));
        }
    }

    async loadLevels() {
        try {
            const response = await fetch('config/levels.json');
            this.levelsData = await response.json();
            this.showLevelSelect();
            this.gameLoop();
        } catch (e) {
            console.error('Failed to load levels:', e);
        }
    }

    showLevelSelect() {
        this.gameState = 'levelSelect';
        this.initPhysics();
    }

    initPhysics() {
        this.nodes = [];
        this.links = [];
        this.activeLinks = [];
        this.hackedNodes = new Set();
        this.initialized = true;
    }

    startLevel(levelId) {
        this.currentLevel = this.levelsData.levels.find(l => l.id === levelId);
        if (!this.currentLevel) return;

        this.gameState = 'playing';
        this.activeLinks = [];
        this.hackedNodes = new Set();
        this.timer = this.currentLevel.timeLimit;

        this.createPhysicsNodes();
        this.startTimer();
        this.sendToServer({
            type: 'LEVEL_START',
            levelId: levelId,
            playerId: this.getPlayerId()
        });
    }

    createPhysicsNodes() {
        this.nodes = [];
        
        this.currentLevel.nodes.forEach(nodeConfig => {
            const node = {
                id: nodeConfig.id,
                x: nodeConfig.x,
                y: nodeConfig.y,
                vx: 0,
                vy: 0,
                radius: nodeConfig.radius,
                type: nodeConfig.type,
                security: nodeConfig.security,
                name: nodeConfig.name,
                pinned: nodeConfig.type === 'source' || nodeConfig.type === 'target',
                hacked: nodeConfig.type === 'source',
                pulsePhase: Math.random() * Math.PI * 2
            };
            
            if (nodeConfig.type === 'source') {
                this.hackedNodes.add(nodeConfig.id);
            }
            
            this.nodes.push(node);
        });

        this.links = this.currentLevel.validLinks.map(link => ({
            from: link.from,
            to: link.to,
            active: false
        }));
    }

    startTimer() {
        if (this.timerInterval) clearInterval(this.timerInterval);
        
        this.timerInterval = setInterval(() => {
            if (this.gameState === 'playing') {
                this.timer--;
                if (this.timer <= 0) {
                    this.gameOver(false);
                }
            }
        }, 1000);
    }

    onMouseDown(e) {
        if (this.gameState !== 'playing') return;
        
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        this.startDrag(x, y);
    }

    onMouseMove(e) {
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        this.updateDrag(x, y);
    }

    onMouseUp(e) {
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        this.endDrag(x, y);
    }

    onTouchStart(e) {
        e.preventDefault();
        if (this.gameState !== 'playing') return;
        
        const touch = e.touches[0];
        const rect = this.canvas.getBoundingClientRect();
        const x = touch.clientX - rect.left;
        const y = touch.clientY - rect.top;
        
        this.startDrag(x, y);
    }

    onTouchMove(e) {
        e.preventDefault();
        const touch = e.touches[0];
        const rect = this.canvas.getBoundingClientRect();
        const x = touch.clientX - rect.left;
        const y = touch.clientY - rect.top;
        
        this.updateDrag(x, y);
    }

    onTouchEnd(e) {
        e.preventDefault();
        const touch = e.changedTouches[0];
        const rect = this.canvas.getBoundingClientRect();
        const x = touch.clientX - rect.left;
        const y = touch.clientY - rect.top;
        
        this.endDrag(x, y);
    }

    startDrag(x, y) {
        const node = this.getNodeAtPosition(x, y);
        if (node && this.hackedNodes.has(node.id)) {
            this.isDragging = true;
            this.dragStart = { nodeId: node.id, x: node.x, y: node.y };
            this.dragEnd = { x, y };
            this.selectedNode = node;
        }
    }

    updateDrag(x, y) {
        if (this.isDragging) {
            this.dragEnd = { x, y };
        }
    }

    endDrag(x, y) {
        if (!this.isDragging) return;
        
        const targetNode = this.getNodeAtPosition(x, y);
        
        if (targetNode && targetNode.id !== this.dragStart.nodeId) {
            this.tryCreateLink(this.dragStart.nodeId, targetNode.id);
        }
        
        this.isDragging = false;
        this.dragStart = null;
        this.dragEnd = null;
        this.selectedNode = null;
    }

    getNodeAtPosition(x, y) {
        return this.nodes.find(node => {
            const dx = node.x - x;
            const dy = node.y - y;
            return Math.sqrt(dx * dx + dy * dy) < node.radius + 10;
        });
    }

    tryCreateLink(fromId, toId) {
        const isValidLink = this.links.some(
            link => (link.from === fromId && link.to === toId) ||
                    (link.from === toId && link.to === fromId)
        );

        if (!isValidLink) {
            this.showMessage('无效链路！', 'error');
            return;
        }

        const alreadyLinked = this.activeLinks.some(
            link => (link.from === fromId && link.to === toId) ||
                    (link.from === toId && link.to === fromId)
        );

        if (alreadyLinked) {
            this.showMessage('链路已存在！', 'warning');
            return;
        }

        const fromNode = this.nodes.find(n => n.id === fromId);
        const toNode = this.nodes.find(n => n.id === toId);
        
        const latency = this.calculateLatency(fromNode, toNode);
        const security = toNode.security;

        this.activeLinks.push({
            from: fromId,
            to: toId,
            latency: latency,
            progress: 0
        });

        this.sendToServer({
            type: 'LINK_SUCCESS',
            levelId: this.currentLevel.id,
            from: fromId,
            to: toId,
            latency: latency,
            security: security,
            playerId: this.getPlayerId()
        });

        this.hackedNodes.add(toId);
        toNode.hacked = true;
        this.showMessage(`入侵成功！延迟: ${latency}ms`, 'success');
        this.createParticles(toNode.x, toNode.y, '#ff0040');

        this.checkLevelComplete();
    }

    calculateLatency(fromNode, toNode) {
        const dx = toNode.x - fromNode.x;
        const dy = toNode.y - fromNode.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const baseLatency = Math.floor(distance / 10);
        const securityPenalty = toNode.security * 5;
        const randomVariance = Math.floor(Math.random() * 10);
        
        return baseLatency + securityPenalty + randomVariance;
    }

    onLinkVerified(data) {
        console.log('Link verified:', data);
    }

    checkLevelComplete() {
        const targetNode = this.nodes.find(n => n.type === 'target');
        if (targetNode && this.hackedNodes.has(targetNode.id)) {
            setTimeout(() => this.gameOver(true), 500);
        }
    }

    gameOver(won) {
        clearInterval(this.timerInterval);
        
        if (won) {
            this.gameState = 'victory';
            const timeBonus = Math.floor(this.timer * 2);
            const totalReward = this.currentLevel.reward + timeBonus;
            
            this.sendToServer({
                type: 'LEVEL_COMPLETE',
                levelId: this.currentLevel.id,
                won: true,
                timeBonus: timeBonus,
                reward: totalReward,
                playerId: this.getPlayerId()
            });
            
            this.coins += totalReward;
        } else {
            this.gameState = 'gameover';
            this.sendToServer({
                type: 'LEVEL_COMPLETE',
                levelId: this.currentLevel.id,
                won: false,
                playerId: this.getPlayerId()
            });
        }
    }

    onLevelComplete(data) {
        console.log('Level complete confirmed:', data);
    }

    createParticles(x, y, color) {
        for (let i = 0; i < 20; i++) {
            this.particles.push({
                x: x,
                y: y,
                vx: (Math.random() - 0.5) * 10,
                vy: (Math.random() - 0.5) * 10,
                life: 1,
                color: color,
                size: Math.random() * 4 + 2
            });
        }
    }

    updatePhysics() {
        if (this.gameState !== 'playing' || !this.currentLevel) return;

        this.nodes.forEach(node => {
            if (node.pinned) return;

            let fx = 0, fy = 0;

            this.nodes.forEach(other => {
                if (other.id === node.id) return;
                const dx = node.x - other.x;
                const dy = node.y - other.y;
                const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                const force = 2000 / (dist * dist);
                fx += (dx / dist) * force;
                fy += (dy / dist) * force;
            });

            this.activeLinks.forEach(link => {
                let otherId = null;
                if (link.from === node.id) otherId = link.to;
                else if (link.to === node.id) otherId = link.from;
                
                if (otherId) {
                    const other = this.nodes.find(n => n.id === otherId);
                    const dx = other.x - node.x;
                    const dy = other.y - node.y;
                    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                    const targetDist = 150;
                    const force = (dist - targetDist) * 0.01;
                    fx += (dx / dist) * force;
                    fy += (dy / dist) * force;
                }
            });

            const targetNode = this.currentLevel.nodes.find(n => n.id === node.id);
            if (targetNode) {
                fx += (targetNode.x - node.x) * 0.02;
                fy += (targetNode.y - node.y) * 0.02;
            }

            node.vx = (node.vx + fx) * 0.9;
            node.vy = (node.vy + fy) * 0.9;
            node.x += node.vx;
            node.y += node.vy;

            node.x = Math.max(node.radius, Math.min(this.canvas.width - node.radius, node.x));
            node.y = Math.max(node.radius, Math.min(this.canvas.height - node.radius, node.y));

            node.pulsePhase += 0.05;
        });

        this.activeLinks.forEach(link => {
            if (link.progress < 1) {
                link.progress = Math.min(1, link.progress + 0.02);
            }
        });

        this.particles = this.particles.filter(p => {
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.02;
            p.vx *= 0.98;
            p.vy *= 0.98;
            return p.life > 0;
        });
    }

    render() {
        this.ctx.fillStyle = '#0a0a1a';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.drawGrid();

        if (this.gameState === 'levelSelect') {
            this.drawLevelSelect();
        } else if (this.gameState === 'playing' || this.gameState === 'victory' || this.gameState === 'gameover') {
            this.drawLinks();
            this.drawNodes();
            
            if (this.isDragging && this.dragStart && this.dragEnd) {
                this.drawDragLine();
            }

            this.drawParticles();
            this.drawHUD();

            if (this.gameState === 'victory') {
                this.drawVictoryScreen();
            } else if (this.gameState === 'gameover') {
                this.drawGameOverScreen();
            }
        }
    }

    drawGrid() {
        this.ctx.strokeStyle = 'rgba(0, 255, 255, 0.05)';
        this.ctx.lineWidth = 1;

        const gridSize = 50;
        for (let x = 0; x < this.canvas.width; x += gridSize) {
            this.ctx.beginPath();
            this.ctx.moveTo(x, 0);
            this.ctx.lineTo(x, this.canvas.height);
            this.ctx.stroke();
        }
        for (let y = 0; y < this.canvas.height; y += gridSize) {
            this.ctx.beginPath();
            this.ctx.moveTo(0, y);
            this.ctx.lineTo(this.canvas.width, y);
            this.ctx.stroke();
        }
    }

    drawLevelSelect() {
        const centerX = this.canvas.width / 2;
        const centerY = this.canvas.height / 2;

        this.ctx.font = 'bold 48px "Courier New", monospace';
        this.ctx.fillStyle = '#00ffff';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('CYBER INTRUSION', centerX, centerY - 200);

        this.ctx.font = '16px "Courier New", monospace';
        this.ctx.fillStyle = '#ff0040';
        this.ctx.fillText('NETWORK HACKING SYSTEM v2.0', centerX, centerY - 160);

        this.ctx.font = '24px "Courier New", monospace';
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillText('选择目标网络', centerX, centerY - 100);

        if (this.levelsData) {
            this.levelsData.levels.forEach((level, index) => {
                const btnY = centerY - 20 + index * 80;
                const btnWidth = 400;
                const btnHeight = 60;
                const btnX = centerX - btnWidth / 2;

                const isHovered = this.mouseX && this.mouseY &&
                    this.mouseX > btnX && this.mouseX < btnX + btnWidth &&
                    this.mouseY > btnY && this.mouseY < btnY + btnHeight;

                this.ctx.fillStyle = isHovered ? 'rgba(0, 255, 255, 0.2)' : 'rgba(0, 255, 255, 0.1)';
                this.ctx.fillRect(btnX, btnY, btnWidth, btnHeight);

                this.ctx.strokeStyle = isHovered ? '#00ffff' : '#00ffff66';
                this.ctx.lineWidth = 2;
                this.ctx.strokeRect(btnX, btnY, btnWidth, btnHeight);

                this.ctx.font = 'bold 20px "Courier New", monospace';
                this.ctx.fillStyle = '#00ffff';
                this.ctx.textAlign = 'left';
                this.ctx.fillText(`[${level.id}] ${level.name}`, btnX + 20, btnY + 25);

                this.ctx.font = '14px "Courier New", monospace';
                this.ctx.fillStyle = '#ff0040';
                this.ctx.fillText(`奖励: ${level.reward} 加密币 | 时限: ${level.timeLimit}s`, btnX + 20, btnY + 48);
            });
        }

        this.ctx.font = '16px "Courier New", monospace';
        this.ctx.fillStyle = '#888888';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(`你的加密币: ${this.coins}`, centerX, centerY + 220);

        this.canvas.onclick = (e) => {
            if (this.gameState !== 'levelSelect' || !this.levelsData) return;
            
            const rect = this.canvas.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;

            this.levelsData.levels.forEach((level, index) => {
                const btnY = centerY - 20 + index * 80;
                const btnWidth = 400;
                const btnHeight = 60;
                const btnX = centerX - btnWidth / 2;

                if (x > btnX && x < btnX + btnWidth && y > btnY && y < btnY + btnHeight) {
                    this.startLevel(level.id);
                }
            });
        };
    }

    drawLinks() {
        this.links.forEach(link => {
            const fromNode = this.nodes.find(n => n.id === link.from);
            const toNode = this.nodes.find(n => n.id === link.to);
            
            if (fromNode && toNode) {
                this.ctx.strokeStyle = 'rgba(0, 255, 255, 0.1)';
                this.ctx.lineWidth = 1;
                this.ctx.setLineDash([5, 5]);
                this.ctx.beginPath();
                this.ctx.moveTo(fromNode.x, fromNode.y);
                this.ctx.lineTo(toNode.x, toNode.y);
                this.ctx.stroke();
                this.ctx.setLineDash([]);
            }
        });

        this.activeLinks.forEach(link => {
            const fromNode = this.nodes.find(n => n.id === link.from);
            const toNode = this.nodes.find(n => n.id === link.to);
            
            if (fromNode && toNode) {
                const gradient = this.ctx.createLinearGradient(
                    fromNode.x, fromNode.y, toNode.x, toNode.y
                );
                gradient.addColorStop(0, '#ff0040');
                gradient.addColorStop(0.5, '#ff4080');
                gradient.addColorStop(1, '#ff0040');

                this.ctx.strokeStyle = gradient;
                this.ctx.lineWidth = 3;
                this.ctx.shadowColor = '#ff0040';
                this.ctx.shadowBlur = 15;
                this.ctx.beginPath();
                this.ctx.moveTo(fromNode.x, fromNode.y);
                this.ctx.lineTo(toNode.x, toNode.y);
                this.ctx.stroke();
                this.ctx.shadowBlur = 0;

                const packetPos = (Date.now() % 2000) / 2000;
                const px = fromNode.x + (toNode.x - fromNode.x) * packetPos;
                const py = fromNode.y + (toNode.y - fromNode.y) * packetPos;

                this.ctx.fillStyle = '#ffffff';
                this.ctx.beginPath();
                this.ctx.arc(px, py, 5, 0, Math.PI * 2);
                this.ctx.fill();
            }
        });
    }

    drawNodes() {
        this.nodes.forEach(node => {
            const pulse = Math.sin(node.pulsePhase) * 0.2 + 1;
            const glowSize = node.radius * pulse;

            const gradient = this.ctx.createRadialGradient(
                node.x, node.y, 0,
                node.x, node.y, glowSize * 2
            );

            let color1, color2, borderColor;
            
            if (node.type === 'source') {
                color1 = 'rgba(0, 255, 100, 0.8)';
                color2 = 'rgba(0, 255, 100, 0)';
                borderColor = '#00ff64';
            } else if (node.type === 'target') {
                color1 = 'rgba(255, 200, 0, 0.8)';
                color2 = 'rgba(255, 200, 0, 0)';
                borderColor = '#ffc800';
            } else if (node.hacked) {
                color1 = 'rgba(255, 0, 64, 0.8)';
                color2 = 'rgba(255, 0, 64, 0)';
                borderColor = '#ff0040';
            } else {
                color1 = 'rgba(0, 255, 255, 0.6)';
                color2 = 'rgba(0, 255, 255, 0)';
                borderColor = '#00ffff';
            }

            gradient.addColorStop(0, color1);
            gradient.addColorStop(1, color2);

            this.ctx.fillStyle = gradient;
            this.ctx.beginPath();
            this.ctx.arc(node.x, node.y, glowSize * 2, 0, Math.PI * 2);
            this.ctx.fill();

            this.ctx.fillStyle = 'rgba(10, 10, 26, 0.9)';
            this.ctx.beginPath();
            this.ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
            this.ctx.fill();

            this.ctx.strokeStyle = borderColor;
            this.ctx.lineWidth = 3;
            this.ctx.beginPath();
            this.ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
            this.ctx.stroke();

            for (let i = 0; i < node.security; i++) {
                const angle = (i / node.security) * Math.PI * 2 + node.pulsePhase;
                const sx = node.x + Math.cos(angle) * (node.radius + 8);
                const sy = node.y + Math.sin(angle) * (node.radius + 8);
                
                this.ctx.fillStyle = '#ff0040';
                this.ctx.beginPath();
                this.ctx.arc(sx, sy, 3, 0, Math.PI * 2);
                this.ctx.fill();
            }

            this.ctx.fillStyle = '#ffffff';
            this.ctx.font = '12px "Courier New", monospace';
            this.ctx.textAlign = 'center';
            this.ctx.fillText(node.name, node.x, node.y + 4);
        });
    }

    drawDragLine() {
        const fromNode = this.nodes.find(n => n.id === this.dragStart.nodeId);
        
        if (fromNode) {
            this.ctx.strokeStyle = '#ff0040';
            this.ctx.lineWidth = 2;
            this.ctx.setLineDash([10, 5]);
            this.ctx.beginPath();
            this.ctx.moveTo(fromNode.x, fromNode.y);
            this.ctx.lineTo(this.dragEnd.x, this.dragEnd.y);
            this.ctx.stroke();
            this.ctx.setLineDash([]);

            const targetNode = this.getNodeAtPosition(this.dragEnd.x, this.dragEnd.y);
            if (targetNode && targetNode.id !== this.dragStart.nodeId) {
                const isValidLink = this.links.some(
                    link => (link.from === this.dragStart.nodeId && link.to === targetNode.id) ||
                            (link.from === targetNode.id && link.to === this.dragStart.nodeId)
                );
                
                this.ctx.strokeStyle = isValidLink ? '#00ff64' : '#ff0040';
                this.ctx.lineWidth = 4;
                this.ctx.beginPath();
                this.ctx.arc(targetNode.x, targetNode.y, targetNode.radius + 10, 0, Math.PI * 2);
                this.ctx.stroke();
            }
        }
    }

    drawParticles() {
        this.particles.forEach(p => {
            this.ctx.globalAlpha = p.life;
            this.ctx.fillStyle = p.color;
            this.ctx.beginPath();
            this.ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
            this.ctx.fill();
        });
        this.ctx.globalAlpha = 1;
    }

    drawHUD() {
        if (!this.currentLevel) return;

        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        this.ctx.fillRect(20, 20, 280, 140);
        
        this.ctx.strokeStyle = '#00ffff';
        this.ctx.lineWidth = 2;
        this.ctx.strokeRect(20, 20, 280, 140);

        this.ctx.font = 'bold 18px "Courier New", monospace';
        this.ctx.fillStyle = '#00ffff';
        this.ctx.textAlign = 'left';
        this.ctx.fillText(`目标: ${this.currentLevel.name}`, 35, 50);

        this.ctx.font = '14px "Courier New", monospace';
        this.ctx.fillStyle = this.timer <= 10 ? '#ff0040' : '#ffc800';
        this.ctx.fillText(`剩余时间: ${this.timer}s`, 35, 75);

        this.ctx.fillStyle = '#ff0040';
        this.ctx.fillText(`加密币: ${this.coins}`, 35, 100);

        this.ctx.fillStyle = '#00ff64';
        this.ctx.fillText(`已入侵: ${this.hackedNodes.size}/${this.nodes.length}`, 35, 125);

        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        this.ctx.fillRect(this.canvas.width - 170, 20, 150, 100);
        
        this.ctx.strokeStyle = '#00ffff';
        this.ctx.strokeRect(this.canvas.width - 170, 20, 150, 100);

        this.ctx.font = '12px "Courier New", monospace';
        this.ctx.fillStyle = '#888888';
        this.ctx.textAlign = 'left';
        this.ctx.fillText('图例:', this.canvas.width - 155, 45);
        
        this.ctx.fillStyle = '#00ff64';
        this.ctx.fillText('● 入口节点', this.canvas.width - 155, 65);
        
        this.ctx.fillStyle = '#ffc800';
        this.ctx.fillText('● 目标服务器', this.canvas.width - 155, 85);
        
        this.ctx.fillStyle = '#00ffff';
        this.ctx.fillText('● 未入侵节点', this.canvas.width - 155, 105);
    }

    drawVictoryScreen() {
        const centerX = this.canvas.width / 2;
        const centerY = this.canvas.height / 2;

        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
        this.ctx.fillRect(centerX - 250, centerY - 150, 500, 300);

        this.ctx.strokeStyle = '#00ff64';
        this.ctx.lineWidth = 3;
        this.ctx.strokeRect(centerX - 250, centerY - 150, 500, 300);

        this.ctx.font = 'bold 48px "Courier New", monospace';
        this.ctx.fillStyle = '#00ff64';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('入侵成功！', centerX, centerY - 70);

        this.ctx.font = '20px "Courier New", monospace';
        this.ctx.fillStyle = '#ff0040';
        this.ctx.fillText(`获得奖励: ${this.currentLevel.reward} 加密币`, centerX, centerY - 20);
        this.ctx.fillText(`时间奖励: ${Math.floor(this.timer * 2)} 加密币`, centerX, centerY + 10);

        this.ctx.font = '24px "Courier New", monospace';
        this.ctx.fillStyle = '#00ffff';
        this.ctx.fillText(`总计: ${this.currentLevel.reward + Math.floor(this.timer * 2)} 加密币`, centerX, centerY + 60);

        this.ctx.font = '18px "Courier New", monospace';
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillText('点击任意位置继续', centerX, centerY + 110);

        this.canvas.onclick = () => {
            if (this.gameState === 'victory') {
                this.showLevelSelect();
                this.canvas.onclick = null;
            }
        };
    }

    drawGameOverScreen() {
        const centerX = this.canvas.width / 2;
        const centerY = this.canvas.height / 2;

        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
        this.ctx.fillRect(centerX - 250, centerY - 150, 500, 300);

        this.ctx.strokeStyle = '#ff0040';
        this.ctx.lineWidth = 3;
        this.ctx.strokeRect(centerX - 250, centerY - 150, 500, 300);

        this.ctx.font = 'bold 48px "Courier New", monospace';
        this.ctx.fillStyle = '#ff0040';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('入侵失败', centerX, centerY - 50);

        this.ctx.font = '20px "Courier New", monospace';
        this.ctx.fillStyle = '#ffc800';
        this.ctx.fillText('连接超时，目标网络已断开', centerX, centerY);

        this.ctx.font = '18px "Courier New", monospace';
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillText('点击任意位置重试', centerX, centerY + 80);

        this.canvas.onclick = () => {
            if (this.gameState === 'gameover') {
                this.showLevelSelect();
                this.canvas.onclick = null;
            }
        };
    }

    showMessage(text, type = 'info') {
        const colors = {
            success: '#00ff64',
            error: '#ff0040',
            warning: '#ffc800',
            info: '#00ffff'
        };

        const msg = {
            text,
            color: colors[type] || colors.info,
            life: 1,
            y: this.canvas.height / 2
        };
        
        this.particles.push({
            x: this.canvas.width / 2,
            y: this.canvas.height / 2 - 50,
            vx: 0,
            vy: -1,
            life: 2,
            color: msg.color,
            size: 0,
            isText: true,
            text: text
        });
    }

    updateUI() {
    }

    gameLoop() {
        this.updatePhysics();
        this.render();
        requestAnimationFrame(() => this.gameLoop());
    }
}

window.addEventListener('load', () => {
    new CyberHackerGame();
});
