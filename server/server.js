const WebSocket = require('ws');
const http = require('http');
const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDB, getPlayer, savePlayer, saveGameRecord, getLevelProgress } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client')));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const activeConnections = new Map();
const gameSessions = new Map();

async function init() {
    try {
        await initDB();
        console.log('Database initialized successfully');
    } catch (error) {
        console.error('Failed to initialize database:', error);
    }
}

init();

wss.on('connection', (ws) => {
    const clientId = generateClientId();
    activeConnections.set(clientId, ws);
    
    console.log(`Client connected: ${clientId}`);

    ws.on('message', async (data) => {
        try {
            const message = JSON.parse(data);
            await handleMessage(clientId, ws, message);
        } catch (error) {
            console.error('Error handling message:', error);
        }
    });

    ws.on('close', () => {
        activeConnections.delete(clientId);
        gameSessions.delete(clientId);
        console.log(`Client disconnected: ${clientId}`);
    });

    ws.on('error', (error) => {
        console.error(`WebSocket error for client ${clientId}:`, error);
    });
});

function generateClientId() {
    return 'client_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
}

async function handleMessage(clientId, ws, message) {
    switch (message.type) {
        case 'PLAYER_JOIN':
            await handlePlayerJoin(clientId, ws, message);
            break;
        case 'LEVEL_START':
            await handleLevelStart(clientId, message);
            break;
        case 'LINK_SUCCESS':
            await handleLinkSuccess(clientId, message);
            break;
        case 'LEVEL_COMPLETE':
            await handleLevelComplete(clientId, message);
            break;
        default:
            console.log('Unknown message type:', message.type);
    }
}

async function handlePlayerJoin(clientId, ws, message) {
    const { playerId } = message;
    
    try {
        let player = await getPlayer(playerId);
        
        if (!player) {
            player = {
                id: playerId,
                coins: 0,
                currentLevel: 1,
                unlockedLevels: [1],
                createdAt: new Date()
            };
            await savePlayer(player);
        }

        gameSessions.set(clientId, {
            playerId: playerId,
            player: player,
            currentLevel: null,
            links: [],
            startTime: null
        });

        sendMessage(ws, {
            type: 'PLAYER_STATE',
            playerId: player.id,
            coins: player.coins,
            currentLevel: player.currentLevel,
            unlockedLevels: player.unlockedLevels
        });

        console.log(`Player joined: ${playerId}`);
    } catch (error) {
        console.error('Error handling player join:', error);
    }
}

async function handleLevelStart(clientId, message) {
    const { levelId, playerId } = message;
    const session = gameSessions.get(clientId);
    
    if (!session || session.playerId !== playerId) {
        return;
    }

    session.currentLevel = levelId;
    session.links = [];
    session.startTime = Date.now();

    try {
        const progress = await getLevelProgress(playerId, levelId);
        console.log(`Level ${levelId} started by ${playerId}`);
    } catch (error) {
        console.error('Error handling level start:', error);
    }
}

async function handleLinkSuccess(clientId, message) {
    const { levelId, from, to, latency, security, playerId } = message;
    const session = gameSessions.get(clientId);
    
    if (!session || session.playerId !== playerId) {
        return;
    }

    const isValid = validateLink(session, from, to, levelId);
    
    if (isValid) {
        session.links.push({ from, to, latency, security, timestamp: Date.now() });

        sendMessage(session.ws || activeConnections.get(clientId), {
            type: 'LINK_VERIFIED',
            valid: true,
            from,
            to,
            latency,
            bonus: calculateLinkBonus(latency, security)
        });
    } else {
        sendMessage(session.ws || activeConnections.get(clientId), {
            type: 'LINK_VERIFIED',
            valid: false,
            from,
            to,
            reason: 'Invalid link path'
        });
    }

    console.log(`Link: ${from} -> ${to}, latency: ${latency}ms, security: ${security}`);
}

function validateLink(session, from, to, levelId) {
    if (!session.currentLevel || session.currentLevel !== levelId) {
        return false;
    }

    const existingLink = session.links.find(l => 
        (l.from === from && l.to === to) || (l.from === to && l.to === from)
    );
    
    if (existingLink) {
        return false;
    }

    return true;
}

function calculateLinkBonus(latency, security) {
    const baseBonus = security * 10;
    const latencyBonus = Math.max(0, 50 - latency);
    return baseBonus + latencyBonus;
}

async function handleLevelComplete(clientId, message) {
    const { levelId, won, timeBonus, reward, playerId } = message;
    const session = gameSessions.get(clientId);
    
    if (!session || session.playerId !== playerId) {
        return;
    }

    try {
        const player = await getPlayer(playerId);
        
        if (won) {
            const totalReward = reward || 0;
            player.coins = (player.coins || 0) + totalReward;
            
            if (!player.unlockedLevels) {
                player.unlockedLevels = [1];
            }
            
            const nextLevel = levelId + 1;
            if (!player.unlockedLevels.includes(nextLevel)) {
                player.unlockedLevels.push(nextLevel);
            }
            
            player.currentLevel = Math.max(player.currentLevel || 1, nextLevel);
            
            await savePlayer(player);
        }

        const playTime = session.startTime ? Math.floor((Date.now() - session.startTime) / 1000) : 0;
        
        await saveGameRecord({
            playerId,
            levelId,
            won,
            score: reward || 0,
            linksCount: session.links.length,
            totalLatency: session.links.reduce((sum, l) => sum + l.latency, 0),
            playTime
        });

        const ws = activeConnections.get(clientId);
        if (ws) {
            sendMessage(ws, {
                type: 'LEVEL_COMPLETE',
                levelId,
                won,
                coins: player.coins,
                unlockedLevels: player.unlockedLevels
            });
        }

        console.log(`Level ${levelId} ${won ? 'completed' : 'failed'} by ${playerId}`);
    } catch (error) {
        console.error('Error handling level complete:', error);
    }

    session.currentLevel = null;
    session.links = [];
    session.startTime = null;
}

function sendMessage(ws, data) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
    }
}

function broadcast(data) {
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
        }
    });
}

app.get('/api/leaderboard', async (req, res) => {
    try {
        const mysql = require('mysql2/promise');
        const connection = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            database: process.env.DB_NAME || 'cyber_hacker'
        });

        const [rows] = await connection.execute(`
            SELECT p.id as playerId, p.coins, COUNT(gr.id) as gamesPlayed
            FROM players p
            LEFT JOIN game_records gr ON p.id = gr.playerId
            GROUP BY p.id
            ORDER BY p.coins DESC
            LIMIT 10
        `);

        await connection.end();
        res.json(rows);
    } catch (error) {
        console.error('Error fetching leaderboard:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/player/:playerId', async (req, res) => {
    try {
        const player = await getPlayer(req.params.playerId);
        if (player) {
            res.json(player);
        } else {
            res.status(404).json({ error: 'Player not found' });
        }
    } catch (error) {
        console.error('Error fetching player:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

const PORT = process.env.PORT || 8080;

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log(`WebSocket server ready`);
    console.log(`Game client: http://localhost:${PORT}`);
});

process.on('SIGINT', () => {
    console.log('Shutting down server...');
    wss.close();
    server.close();
    process.exit(0);
});

module.exports = { wss, server };
