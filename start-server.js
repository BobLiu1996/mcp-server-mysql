#!/usr/bin/env node

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// 解析命令行参数
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    configPath: './config.json'
  };
  
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--config' && i + 1 < args.length) {
      config.configPath = args[i + 1];
      i++; // 跳过下一个参数
    } else if (args[i] === '--help' || args[i] === '-h') {
      console.log(`
MCP MySQL Server Manager

用法: node start-server.js [选项]

选项:
  --config <path>    指定配置文件路径 (默认: ./config.json)
  --help, -h         显示帮助信息

示例:
  node start-server.js --config /path/to/config.json
  node start-server.js --config ./my-config.json
      `);
      process.exit(0);
    }
  }
  
  return config;
}

// 加载配置文件
function loadConfig(configPath) {
  try {
    const fullPath = path.resolve(configPath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`配置文件不存在: ${fullPath}`);
    }
    
    const configContent = fs.readFileSync(fullPath, 'utf8');
    const config = JSON.parse(configContent);
    
    // 验证配置结构
    if (!config.mysql) {
      throw new Error('配置文件缺少 mysql 配置');
    }
    if (!config.permissions) {
      throw new Error('配置文件缺少 permissions 配置');
    }
    if (!config.logging) {
      throw new Error('配置文件缺少 logging 配置');
    }
    
    return config;
  } catch (error) {
    console.error(`加载配置文件失败: ${error.message}`);
    process.exit(1);
  }
}

class ServerManager {
  constructor(config) {
    this.serverProcess = null;
    this.restartCount = 0;
    this.maxRestarts = 10;
    this.restartDelay = 5000; // 5 seconds
    this.serverPath = path.resolve(__dirname, 'src/server-final.js');
    this.config = config;
  }

  start() {
    console.log('Starting MCP MySQL server...');
    this.spawnServer();
  }

  spawnServer() {
    // 将配置传递给服务器进程
    const env = {
      ...process.env,
      // 传递配置文件路径
      MCP_CONFIG_PATH: path.resolve(this.config.configPath),
      // 为了向后兼容，也传递环境变量（但优先使用配置文件）
      MYSQL_HOST: this.config.mysql.host,
      MYSQL_PORT: this.config.mysql.port.toString(),
      MYSQL_USER: this.config.mysql.user,
      MYSQL_PASSWORD: this.config.mysql.password,
      MYSQL_DATABASE: this.config.mysql.database,
      MCP_LOG_DIR: this.config.logging.logDir,
      MCP_LOG_FILE: this.config.logging.logFile,
      MCP_DDL_LOG_FILE: this.config.logging.ddlLogFile,
      ALLOW_DDL: this.config.permissions.allowDDL.toString(),
      ALLOW_DROP: this.config.permissions.allowDrop.toString(),
      ALLOW_DELETE: this.config.permissions.allowDelete.toString()
    };

    this.serverProcess = spawn('node', [this.serverPath], {
      stdio: ['inherit', 'inherit', 'inherit'],
      env: env
    });

    console.log(`Server process started, PID: ${this.serverProcess.pid}`);

    this.serverProcess.on('close', (code) => {
      console.log(`Server process exited, exit code: ${code}`);
      this.handleServerExit(code);
    });

    this.serverProcess.on('error', (err) => {
      console.error('Server process error:', err.message);
      this.handleServerError(err);
    });

    // Handle process signals
    process.on('SIGTERM', () => {
      console.log('Received SIGTERM signal, shutting down server...');
      this.shutdown();
    });

    process.on('SIGINT', () => {
      console.log('Received SIGINT signal, shutting down server...');
      this.shutdown();
    });
  }

  handleServerExit(code) {
    if (code === 0) {
      console.log('Server exited normally');
      process.exit(0);
    } else {
      console.error(`Server exited abnormally, exit code: ${code}`);
      this.restartServer();
    }
  }

  handleServerError(err) {
    console.error('Server process error:', err.message);
    this.restartServer();
  }

  restartServer() {
    if (this.restartCount < this.maxRestarts) {
      this.restartCount++;
      console.log(`Restarting server... (${this.restartCount}/${this.maxRestarts})`);
      
      setTimeout(() => {
        this.spawnServer();
      }, this.restartDelay);
    } else {
      console.error(`Reached maximum restart count (${this.maxRestarts}), stopping restarts`);
      process.exit(1);
    }
  }

  shutdown() {
    if (this.serverProcess) {
      console.log('Sending SIGTERM signal to server process...');
      this.serverProcess.kill('SIGTERM');
      
              // Wait 5 seconds then force exit
      setTimeout(() => {
        if (this.serverProcess) {
          console.log('Force killing server process...');
          this.serverProcess.kill('SIGKILL');
        }
        process.exit(0);
      }, 5000);
    } else {
      process.exit(0);
    }
  }
}

// 解析命令行参数并加载配置
const args = parseArgs();
const config = loadConfig(args.configPath);

// Start server manager
const manager = new ServerManager(config);
manager.start(); 