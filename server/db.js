const mysql = require('mysql2/promise');

const DB_CONFIG = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cyber_hacker',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

let pool = null;

async function initDB() {
    try {
        const tempConnection = await mysql.createConnection({
            host: DB_CONFIG.host,
            user: DB_CONFIG.user,
            password: DB_CONFIG.password
        });

        await tempConnection.execute(`CREATE DATABASE IF NOT EXISTS \`${DB_CONFIG.database}\``);
        await tempConnection.end();

        pool = mysql.createPool(DB_CONFIG);

        await createTables();
        
        console.log('Database initialized successfully');
    } catch (error) {
        console.error('Database initialization error:', error.message);
        console.log('Running without database - data will not be persisted');
    }
}

async function createTables() {
    if (!pool) return;

    const createPlayersTable = `
        CREATE TABLE IF NOT EXISTS players (
            id VARCHAR(64) PRIMARY KEY,
            coins INT DEFAULT 0,
            currentLevel INT DEFAULT 1,
            unlockedLevels TEXT,
            createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_coins (coins)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `;

    const createGameRecordsTable = `
        CREATE TABLE IF NOT EXISTS game_records (
            id INT AUTO_INCREMENT PRIMARY KEY,
            playerId VARCHAR(64),
            levelId INT,
            won BOOLEAN DEFAULT FALSE,
            score INT DEFAULT 0,
            linksCount INT DEFAULT 0,
            totalLatency INT DEFAULT 0,
            playTime INT DEFAULT 0,
            createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_player (playerId),
            INDEX idx_level (levelId),
            INDEX idx_won (won),
            FOREIGN KEY (playerId) REFERENCES players(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `;

    const createLevelProgressTable = `
        CREATE TABLE IF NOT EXISTS level_progress (
            id INT AUTO_INCREMENT PRIMARY KEY,
            playerId VARCHAR(64),
            levelId INT,
            bestScore INT DEFAULT 0,
            bestTime INT DEFAULT NULL,
            completed BOOLEAN DEFAULT FALSE,
            attempts INT DEFAULT 0,
            createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY unique_player_level (playerId, levelId),
            FOREIGN KEY (playerId) REFERENCES players(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `;

    try {
        await pool.execute(createPlayersTable);
        await pool.execute(createGameRecordsTable);
        await pool.execute(createLevelProgressTable);
        console.log('Tables created successfully');
    } catch (error) {
        console.error('Error creating tables:', error);
        throw error;
    }
}

async function getConnection() {
    if (!pool) {
        throw new Error('Database pool not initialized');
    }
    return await pool.getConnection();
}

async function getPlayer(playerId) {
    if (!pool) {
        return getMockPlayer(playerId);
    }

    try {
        const connection = await getConnection();
        const [rows] = await connection.execute(
            'SELECT * FROM players WHERE id = ?',
            [playerId]
        );
        connection.release();

        if (rows.length === 0) {
            return null;
        }

        const player = rows[0];
        if (player.unlockedLevels) {
            player.unlockedLevels = JSON.parse(player.unlockedLevels);
        }

        return player;
    } catch (error) {
        console.error('Error getting player:', error);
        return getMockPlayer(playerId);
    }
}

function getMockPlayer(playerId) {
    return {
        id: playerId,
        coins: 0,
        currentLevel: 1,
        unlockedLevels: [1],
        createdAt: new Date()
    };
}

async function savePlayer(player) {
    if (!pool) {
        console.log('Mock save player:', player.id, player.coins);
        return true;
    }

    try {
        const connection = await getConnection();
        
        const unlockedLevelsJson = player.unlockedLevels 
            ? JSON.stringify(player.unlockedLevels) 
            : JSON.stringify([1]);

        const [result] = await connection.execute(`
            INSERT INTO players (id, coins, currentLevel, unlockedLevels)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                coins = VALUES(coins),
                currentLevel = VALUES(currentLevel),
                unlockedLevels = VALUES(unlockedLevels)
        `, [
            player.id,
            player.coins || 0,
            player.currentLevel || 1,
            unlockedLevelsJson
        ]);

        connection.release();
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error saving player:', error);
        return false;
    }
}

async function saveGameRecord(record) {
    if (!pool) {
        console.log('Mock save game record:', record);
        return true;
    }

    try {
        const connection = await getConnection();
        
        const [result] = await connection.execute(`
            INSERT INTO game_records 
            (playerId, levelId, won, score, linksCount, totalLatency, playTime)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
            record.playerId,
            record.levelId,
            record.won,
            record.score || 0,
            record.linksCount || 0,
            record.totalLatency || 0,
            record.playTime || 0
        ]);

        await updateLevelProgress(record);

        connection.release();
        return result.insertId;
    } catch (error) {
        console.error('Error saving game record:', error);
        return null;
    }
}

async function updateLevelProgress(record) {
    if (!pool) return;

    try {
        const connection = await getConnection();
        
        const [existing] = await connection.execute(`
            SELECT * FROM level_progress WHERE playerId = ? AND levelId = ?
        `, [record.playerId, record.levelId]);

        if (existing.length === 0) {
            await connection.execute(`
                INSERT INTO level_progress 
                (playerId, levelId, bestScore, bestTime, completed, attempts)
                VALUES (?, ?, ?, ?, ?, 1)
            `, [
                record.playerId,
                record.levelId,
                record.score || 0,
                record.won ? record.playTime : null,
                record.won
            ]);
        } else {
            const current = existing[0];
            const newBestScore = Math.max(current.bestScore || 0, record.score || 0);
            const newBestTime = record.won 
                ? (current.bestTime ? Math.min(current.bestTime, record.playTime) : record.playTime)
                : current.bestTime;
            const newCompleted = current.completed || record.won;

            await connection.execute(`
                UPDATE level_progress 
                SET bestScore = ?, bestTime = ?, completed = ?, attempts = attempts + 1
                WHERE playerId = ? AND levelId = ?
            `, [
                newBestScore,
                newBestTime,
                newCompleted,
                record.playerId,
                record.levelId
            ]);
        }

        connection.release();
    } catch (error) {
        console.error('Error updating level progress:', error);
    }
}

async function getLevelProgress(playerId, levelId) {
    if (!pool) {
        return {
            playerId,
            levelId,
            bestScore: 0,
            bestTime: null,
            completed: false,
            attempts: 0
        };
    }

    try {
        const connection = await getConnection();
        const [rows] = await connection.execute(`
            SELECT * FROM level_progress WHERE playerId = ? AND levelId = ?
        `, [playerId, levelId]);
        connection.release();

        if (rows.length === 0) {
            return null;
        }

        return rows[0];
    } catch (error) {
        console.error('Error getting level progress:', error);
        return null;
    }
}

async function getPlayerProgress(playerId) {
    if (!pool) {
        return [];
    }

    try {
        const connection = await getConnection();
        const [rows] = await connection.execute(`
            SELECT * FROM level_progress WHERE playerId = ? ORDER BY levelId
        `, [playerId]);
        connection.release();

        return rows;
    } catch (error) {
        console.error('Error getting player progress:', error);
        return [];
    }
}

async function getLeaderboard(limit = 10) {
    if (!pool) {
        return [];
    }

    try {
        const connection = await getConnection();
        const [rows] = await connection.execute(`
            SELECT 
                p.id as playerId,
                p.coins,
                COUNT(DISTINCT lp.levelId) as levelsCompleted,
                COUNT(gr.id) as gamesPlayed
            FROM players p
            LEFT JOIN level_progress lp ON p.id = lp.playerId AND lp.completed = true
            LEFT JOIN game_records gr ON p.id = gr.playerId
            GROUP BY p.id
            ORDER BY p.coins DESC
            LIMIT ?
        `, [limit]);
        connection.release();

        return rows;
    } catch (error) {
        console.error('Error getting leaderboard:', error);
        return [];
    }
}

async function closeDB() {
    if (pool) {
        await pool.end();
        pool = null;
        console.log('Database connection closed');
    }
}

module.exports = {
    initDB,
    getConnection,
    getPlayer,
    savePlayer,
    saveGameRecord,
    getLevelProgress,
    getPlayerProgress,
    getLeaderboard,
    closeDB
};
