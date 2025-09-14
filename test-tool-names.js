#!/usr/bin/env node

const { spawn } = require('child_process');
const path = require('path');

console.log('测试工具名称隔离...\n');

// 测试工具列表请求
function testToolList(configFile, instanceName) {
  return new Promise((resolve, reject) => {
    console.log(`测试 ${instanceName} 实例的工具列表...`);
    
    const child = spawn('node', ['bin/cli.js', '--config', configFile], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
    
    let output = '';
    let errorOutput = '';
    
    child.stdout.on('data', (data) => {
      output += data.toString();
    });
    
    child.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });
    
    // 发送工具列表请求
    setTimeout(() => {
      const request = {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {}
      };
      
      child.stdin.write(JSON.stringify(request) + '\n');
    }, 2000);
    
    // 等待响应
    setTimeout(() => {
      child.kill('SIGTERM');
      
      try {
        const lines = output.trim().split('\n');
        const responses = lines.filter(line => line.trim()).map(line => {
          try {
            return JSON.parse(line);
          } catch (e) {
            return null;
          }
        }).filter(r => r !== null);
        
        if (responses.length > 0) {
          const response = responses[0];
          if (response.result && response.result.tools) {
            const toolNames = response.result.tools.map(tool => tool.name);
            console.log(`${instanceName} 实例工具列表:`);
            toolNames.forEach(name => {
              console.log(`  - ${name}`);
            });
            console.log('');
            resolve(toolNames);
          } else {
            console.log(`${instanceName} 实例响应格式错误`);
            resolve([]);
          }
        } else {
          console.log(`${instanceName} 实例无响应`);
          resolve([]);
        }
      } catch (error) {
        console.log(`${instanceName} 实例解析错误: ${error.message}`);
        resolve([]);
      }
    }, 5000);
    
    child.on('error', (error) => {
      console.log(`${instanceName} 实例启动错误: ${error.message}`);
      resolve([]);
    });
  });
}

// 测试两个实例
async function runTest() {
  const devTools = await testToolList('./config-dev.json', '开发环境');
  const prodTools = await testToolList('./config-prod.json', '生产环境');
  
  console.log('=== 测试结果 ===');
  console.log(`开发环境工具数量: ${devTools.length}`);
  console.log(`生产环境工具数量: ${prodTools.length}`);
  
  // 检查工具名称是否包含实例前缀
  const devPrefixed = devTools.every(name => name.startsWith('dev_'));
  const prodPrefixed = prodTools.every(name => name.startsWith('prod_'));
  
  console.log(`开发环境工具名称正确: ${devPrefixed ? '✅' : '❌'}`);
  console.log(`生产环境工具名称正确: ${prodPrefixed ? '✅' : '❌'}`);
  
  if (devPrefixed && prodPrefixed) {
    console.log('\n🎉 工具名称隔离测试通过！');
  } else {
    console.log('\n❌ 工具名称隔离测试失败！');
  }
}

runTest().catch(console.error);
