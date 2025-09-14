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
MCP MySQL Server

用法: mcp-server-mysql [选项]

选项:
  --config <path>    指定配置文件路径 (默认: ./config.json)
  --help, -h         显示帮助信息

示例:
  mcp-server-mysql --config /path/to/config.json
  mcp-server-mysql --config ./my-config.json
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

// 全局配置变量
let globalConfig = null;

// 日志配置
const getLogConfig = () => {
  const logDir = globalConfig?.logging?.logDir || './logs';
  const logFile = globalConfig?.logging?.logFile || 'mcp-mysql-cli.log';
  return {
    dir: logDir,
    file: logFile,
    fullPath: path.join(logDir, logFile)
  };
};

// 确保日志目录存在
const ensureLogDir = () => {
  const { dir } = getLogConfig();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
};

// 写入日志
const writeLog = (level, message, data = null) => {
  const timestamp = new Date().toISOString();
  const logEntry = {
    timestamp,
    level,
    message,
    data: data ? JSON.stringify(data) : null
  };
  
  const logLine = `${timestamp} | ${level} | ${message}${data ? ` | ${JSON.stringify(data)}` : ''}\n`;
  
  try {
    ensureLogDir();
    const { fullPath } = getLogConfig();
    fs.appendFileSync(fullPath, logLine, 'utf8');
  } catch (err) {
    console.error('Failed to write log file:', err.message);
  }
  
  // 同时输出到控制台
  console.error(`[${level}] ${message}`);
};

// 解析命令行参数并加载配置
const args = parseArgs();
globalConfig = loadConfig(args.configPath);

// Get server script path
const serverPath = path.resolve(__dirname, '../src/server-final.js');

// Check if server file exists
if (!fs.existsSync(serverPath)) {
  const errorMsg = `Server file not found: ${serverPath}`;
  writeLog('ERROR', errorMsg);
  process.exit(1);
}

writeLog('INFO', `Starting MCP MySQL server from: ${serverPath}`);
writeLog('INFO', `Using config file: ${path.resolve(args.configPath)}`);

let server = null;

// Function to start server
function startServer() {
  // 将配置传递给服务器进程
  const env = {
    ...process.env,
    // 传递配置文件路径
    MCP_CONFIG_PATH: path.resolve(args.configPath),
    // 为了向后兼容，也传递环境变量（但优先使用配置文件）
    MYSQL_HOST: globalConfig.mysql.host,
    MYSQL_PORT: globalConfig.mysql.port.toString(),
    MYSQL_USER: globalConfig.mysql.user,
    MYSQL_PASSWORD: globalConfig.mysql.password,
    MYSQL_DATABASE: globalConfig.mysql.database,
    MCP_LOG_DIR: globalConfig.logging.logDir,
    MCP_LOG_FILE: globalConfig.logging.logFile,
    MCP_DDL_LOG_FILE: globalConfig.logging.ddlLogFile,
    ALLOW_DDL: globalConfig.permissions.allowDDL.toString(),
    ALLOW_DROP: globalConfig.permissions.allowDrop.toString(),
    ALLOW_DELETE: globalConfig.permissions.allowDelete.toString()
  };

  writeLog('INFO', 'Starting MCP MySQL server with config:', {
    configFile: path.resolve(args.configPath),
    mysql: {
      host: globalConfig.mysql.host,
      port: globalConfig.mysql.port,
      user: globalConfig.mysql.user,
      database: globalConfig.mysql.database
    },
    permissions: {
      allowDDL: globalConfig.permissions.allowDDL,
      allowDrop: globalConfig.permissions.allowDrop,
      allowDelete: globalConfig.permissions.allowDelete
    },
    logging: {
      logDir: globalConfig.logging.logDir,
      logFile: globalConfig.logging.logFile,
      ddlLogFile: globalConfig.logging.ddlLogFile
    }
  });

  server = spawn('node', [serverPath], {
    stdio: ['inherit', 'inherit', 'inherit'],
    env: env
  });

  writeLog('INFO', `MCP MySQL server process started with PID: ${server.pid}`);

  // Add signal handling debug info
  writeLog('INFO', 'Signal handlers registered for SIGINT and SIGTERM');
  writeLog('INFO', 'Press Ctrl+C to gracefully shutdown the server');
  
}

// Start the server
startServer();

// Handle process exit
server.on('close', (code) => {
  writeLog('INFO', `MCP MySQL server exited with code: ${code}`);
  // Clear any pending shutdown timeout
  if (global.shutdownTimeout) {
    clearTimeout(global.shutdownTimeout);
  }
  
  // Check if this is a restart request
  if (code === 0) {
    writeLog('INFO', 'Server requested restart, restarting...');
    setTimeout(() => {
      startServer();
    }, 2000); // Wait 2 seconds before restart
  } else {
    // Exit CLI process when server exits with error
    setTimeout(() => {
      writeLog('INFO', 'CLI process exiting after server shutdown');
      process.exit(code);
    }, 1000);
  }
});

// Handle server error
server.on('error', (err) => {
  writeLog('ERROR', 'Server process error:', {
    error: err.message,
    stack: err.stack
  });
  process.exit(1);
});

// Handle errors
server.on('error', (err) => {
  writeLog('ERROR', 'Failed to start MCP MySQL server:', {
    error: err.message,
    stack: err.stack
  });
  process.exit(1);
});

// Handle signals
process.on('SIGINT', () => {
  writeLog('INFO', 'Received SIGINT, shutting down server...');
  gracefulShutdown('SIGINT');
});

process.on('SIGTERM', () => {
  writeLog('INFO', 'Received SIGTERM, shutting down server...');
  gracefulShutdown('SIGTERM');
});

// Handle Windows specific signals
process.on('SIGBREAK', () => {
  writeLog('INFO', 'Received SIGBREAK, shutting down server...');
  gracefulShutdown('SIGTERM');
});

// Handle restart signal from server
process.on('SIGUSR1', () => {
  writeLog('INFO', 'Received restart signal from server...');
  restartServer();
});

// Handle process exit
process.on('exit', (code) => {
  writeLog('INFO', `CLI process exiting with code: ${code}`);
});

// Graceful shutdown function
function gracefulShutdown(signal) {
  // Set a timeout to force exit if server doesn't respond
  global.shutdownTimeout = setTimeout(() => {
    writeLog('WARN', 'Server shutdown timeout, forcing exit...');
    try {
      if (server) {
        server.kill('SIGKILL');
      }
    } catch (err) {
      writeLog('ERROR', 'Failed to force kill server:', {
        error: err.message
      });
    }
    process.exit(1);
  }, 10000); // 10 seconds timeout
  
  // Try graceful shutdown
  try {
    if (server) {
      server.kill(signal);
      writeLog('INFO', `Sent ${signal} signal to server process ${server.pid}`);
    } else {
      writeLog('WARN', 'No server process to shutdown');
      process.exit(0);
    }
  } catch (err) {
    writeLog('ERROR', `Failed to send ${signal} signal to server:`, {
      error: err.message
    });
    if (global.shutdownTimeout) {
      clearTimeout(global.shutdownTimeout);
    }
    process.exit(1);
  }
}

// Restart server function
function restartServer() {
  writeLog('INFO', 'Restarting MCP server...');
  if (server) {
    try {
      server.kill('SIGTERM');
      setTimeout(() => {
        if (server && !server.killed) {
          writeLog('WARN', 'Server not responding to SIGTERM, forcing kill...');
          server.kill('SIGKILL');
        }
        startServer();
      }, 3000); // Wait 3 seconds for graceful shutdown
    } catch (err) {
      writeLog('ERROR', 'Failed to stop server for restart:', { error: err.message });
      startServer();
    }
  } else {
    startServer();
  }
}

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  writeLog('ERROR', 'Uncaught exception in CLI:', {
    error: err.message,
    stack: err.stack
  });
  server.kill('SIGTERM');
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  writeLog('ERROR', 'Unhandled Promise rejection in CLI:', {
    reason: reason.toString(),
    promise: promise.toString()
  });
  server.kill('SIGTERM');
  process.exit(1);
}); 