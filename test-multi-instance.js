#!/usr/bin/env node

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

console.log('测试多实例配置...\n');

// 测试配置
const configs = [
  { name: 'dev', file: './config-dev.json' },
  { name: 'prod', file: './config-prod.json' }
];

const processes = [];

// 启动多个实例
configs.forEach((config, index) => {
  console.log(`启动 ${config.name} 实例...`);
  
  const child = spawn('node', ['bin/cli.js', '--config', config.file], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env }
  });
  
  processes.push({ name: config.name, process: child });
  
  child.stdout.on('data', (data) => {
    console.log(`[${config.name}] ${data.toString().trim()}`);
  });
  
  child.stderr.on('data', (data) => {
    const output = data.toString().trim();
    if (output.includes('Log directory:') || output.includes('Log file:')) {
      console.log(`[${config.name}] ${output}`);
    }
  });
  
  child.on('close', (code) => {
    console.log(`[${config.name}] 进程退出，代码: ${code}`);
  });
});

// 5秒后检查日志目录
setTimeout(() => {
  console.log('\n检查日志目录结构...');
  
  const logsDir = './logs';
  if (fs.existsSync(logsDir)) {
    const entries = fs.readdirSync(logsDir, { withFileTypes: true });
    console.log('日志目录内容:');
    entries.forEach(entry => {
      if (entry.isDirectory()) {
        console.log(`  📁 ${entry.name}/`);
        const subEntries = fs.readdirSync(path.join(logsDir, entry.name));
        subEntries.forEach(file => {
          console.log(`    📄 ${file}`);
        });
      } else {
        console.log(`  📄 ${entry.name}`);
      }
    });
  } else {
    console.log('日志目录不存在');
  }
  
  // 清理进程
  console.log('\n清理测试进程...');
  processes.forEach(({ name, process: proc }) => {
    console.log(`终止 ${name} 进程...`);
    proc.kill('SIGTERM');
  });
  
  setTimeout(() => {
    console.log('测试完成');
    process.exit(0);
  }, 2000);
  
}, 5000);
