# CYBER INTRUSION - 黑客网络入侵游戏

一个赛博朋克风格的 2D 策略游戏，玩家通过在网络服务器节点之间建立数据连接来入侵目标系统。

## 项目特色

- 🎮 **赛博朋克视觉风格** - 霓虹灯光、CRT 扫描线效果、动态粒子系统
- ⚡ **物理引擎** - 节点带有弹性物理效果，模拟真实网络拓扑
- 🔗 **链路入侵** - 鼠标拖拽建立红色数据传输链路
- 📡 **WebSocket 同步** - 实时前后端通信
- 💾 **MySQL 持久化** - 玩家进度和金币数据垂直存储
- 🏆 **关卡系统** - 3 个难度递增的关卡

## 技术栈

### 前端
- 原生 Canvas API 渲染
- 自定义物理引擎（Matter.js 风格）
- WebSocket 客户端

### 后端
- Node.js + Express
- WebSocket (ws 库)
- MySQL + mysql2
- CORS 支持

## 项目结构

```
cb5/
├── client/
│   ├── index.html          # 游戏入口页面
│   ├── css/
│   │   └── style.css       # 赛博朋克风格样式
│   ├── js/
│   │   └── game.js         # 游戏核心逻辑
│   └── config/
│       └── levels.json     # 关卡配置
├── server/
│   ├── server.js           # WebSocket + HTTP 服务器
│   └── db.js               # MySQL 数据库模块
├── package.json
├── .env.example
└── README.md
```

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置数据库

复制 `.env.example` 为 `.env` 并修改数据库配置：

```bash
cp .env.example .env
```

编辑 `.env` 文件：

```env
PORT=8080
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=cyber_hacker
```

### 3. 启动 MySQL

确保 MySQL 服务已运行，数据库将在服务器启动时自动创建。

### 4. 启动服务器

```bash
npm start
```

或使用开发模式（自动重启）：

```bash
npm run dev
```

### 5. 访问游戏

在浏览器中打开：`http://localhost:8080`

## 游戏玩法

### 基本操作

1. **选择关卡** - 点击关卡按钮开始游戏
2. **建立连接** - 从已入侵节点（绿色/红色）拖拽鼠标到目标节点
3. **入侵目标** - 成功建立有效链路后节点被入侵
4. **完成关卡** - 入侵到目标服务器（金色节点）即可获胜

### 游戏规则

- 只能从**已入侵节点**开始拖拽
- 只有配置文件中定义的**有效链路**才能建立连接
- 每个节点有**安全等级**，影响链路延迟
- **时间限制**内完成入侵获得额外奖励
- 链路延迟越低，获得的额外奖励越高

### 节点类型

| 颜色 | 类型 | 说明 |
|------|------|------|
| 🟢 绿色 | 入口节点 | 起始点，默认已入侵 |
| 🟡 金色 | 目标服务器 | 最终目标，入侵后关卡完成 |
| 🔴 红色 | 已入侵节点 | 可以继续建立新连接 |
| 🔵 青色 | 未入侵节点 | 需要通过链路入侵 |

## 核心流程

### WebSocket 消息协议

#### 客户端 -> 服务器

| 消息类型 | 说明 |
|----------|------|
| `PLAYER_JOIN` | 玩家加入游戏 |
| `LEVEL_START` | 开始新关卡 |
| `LINK_SUCCESS` | 成功建立链路 |
| `LEVEL_COMPLETE` | 关卡完成（胜利/失败） |

#### 服务器 -> 客户端

| 消息类型 | 说明 |
|----------|------|
| `PLAYER_STATE` | 玩家状态（金币、关卡进度） |
| `LINK_VERIFIED` | 链路验证结果 |
| `LEVEL_COMPLETE` | 关卡结算结果 |

### 链路延迟计算

```
总延迟 = 基础延迟 + 安全惩罚 + 随机波动
基础延迟 = 节点距离 / 10
安全惩罚 = 目标节点安全等级 * 5
```

### 关卡结算

```
总奖励 = 关卡基础奖励 + 时间奖励
时间奖励 = 剩余秒数 * 2
```

## API 接口

### 获取排行榜

```
GET /api/leaderboard
```

响应示例：
```json
[
  {
    "playerId": "player_xxx",
    "coins": 1500,
    "gamesPlayed": 25
  }
]
```

### 获取玩家信息

```
GET /api/player/:playerId
```

## 数据库设计

### players 表

| 字段 | 类型 | 说明 |
|------|------|------|
| id | VARCHAR(64) | 玩家ID（主键） |
| coins | INT | 加密币数量 |
| currentLevel | INT | 当前关卡 |
| unlockedLevels | TEXT | 已解锁关卡（JSON） |
| createdAt | TIMESTAMP | 创建时间 |
| updatedAt | TIMESTAMP | 更新时间 |

### game_records 表

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INT | 记录ID |
| playerId | VARCHAR(64) | 玩家ID |
| levelId | INT | 关卡ID |
| won | BOOLEAN | 是否获胜 |
| score | INT | 得分 |
| linksCount | INT | 链路数量 |
| totalLatency | INT | 总延迟 |
| playTime | INT | 游戏时长(秒) |
| createdAt | TIMESTAMP | 创建时间 |

### level_progress 表

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INT | 进度ID |
| playerId | VARCHAR(64) | 玩家ID |
| levelId | INT | 关卡ID |
| bestScore | INT | 最高得分 |
| bestTime | INT | 最快通关时间 |
| completed | BOOLEAN | 是否完成 |
| attempts | INT | 尝试次数 |

## 关卡配置

关卡配置文件位于 `client/config/levels.json`，可以自定义添加新关卡：

```json
{
  "id": 1,
  "name": "关卡名称",
  "description": "关卡描述",
  "reward": 100,
  "timeLimit": 60,
  "nodes": [
    { "id": "start", "x": 100, "y": 300, "radius": 30, "type": "source", "security": 0, "name": "入口" },
    { "id": "target", "x": 550, "y": 300, "radius": 35, "type": "target", "security": 2, "name": "目标" }
  ],
  "validLinks": [
    { "from": "start", "to": "target" }
  ]
}
```

## 开发说明

### 添加新关卡

1. 在 `levels.json` 中添加关卡配置
2. 定义节点位置和属性
3. 配置有效链路
4. 重启服务器生效

### 修改视觉效果

- 颜色主题：`game.js` 中的颜色常量
- 动画效果：`drawNodes()` 和 `drawLinks()` 方法
- CRT 效果：`css/style.css` 中的扫描线和闪烁动画

## 常见问题

### Q: 没有 MySQL 可以运行吗？

A: 可以。服务器会自动检测数据库连接，如果失败会降级到模拟模式，数据不会持久化。

### Q: 如何重置玩家进度？

A: 清除浏览器 localStorage 中的 `playerId`，或直接在数据库中删除对应记录。

### Q: 支持移动端吗？

A: 支持，已适配触摸事件。

## 许可证

MIT License
