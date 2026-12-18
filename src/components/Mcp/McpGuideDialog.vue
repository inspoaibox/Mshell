<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
    title="Agent / MCP 使用详情"
    width="900px"
    top="5vh"
    class="mcp-guide-dialog"
    append-to-body
    destroy-on-close
  >
    <div class="mcp-guide">
      <el-alert type="warning" :closable="false" show-icon>
        <template #title>写文件和修改命令属于高风险能力</template>
        <template #default>
          “查询”拒绝写入，“确认”逐次显示具体操作并等待批准，“执行”允许持有 MCP Token
          的客户端连续修改服务器。
        </template>
      </el-alert>

      <el-tabs v-model="activeTab" class="mcp-guide-tabs">
        <el-tab-pane label="接入配置" name="setup">
          <div class="mcp-guide-content">
            <section>
              <h4>启用顺序</h4>
              <ol>
                <li>先在 MShell 中连接目标 SSH 会话。</li>
                <li>打开“启用 MCP 服务”，确认状态为“运行中”。</li>
                <li>在“客户端配置”中复制命令或一键写入 Claude Code、Codex、Cursor 的配置。</li>
                <li>保存客户端配置后，完全退出并重开 Agent，然后新建任务。</li>
              </ol>
            </section>

            <section>
              <h4>Codex 图形界面</h4>
              <div class="mcp-guide-table-wrap">
                <table class="mcp-guide-table">
                  <thead>
                    <tr>
                      <th>字段</th>
                      <th>填写内容</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>类型</td>
                      <td>流式 HTTP，不要选择 STDIO</td>
                    </tr>
                    <tr>
                      <td>URL</td>
                      <td>
                        <code>{{ endpoint }}</code>
                      </td>
                    </tr>
                    <tr>
                      <td>Bearer 令牌环境变量</td>
                      <td>直接标头模式下留空</td>
                    </tr>
                    <tr>
                      <td>标头键</td>
                      <td><code>Authorization</code></td>
                    </tr>
                    <tr>
                      <td>标头值</td>
                      <td><code>Bearer &lt;MShell MCP Token&gt;</code></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>
                标头值必须包含 <code>Bearer</code> 和后面的空格。不要同时配置直接标头和 Bearer
                环境变量。
              </p>
            </section>

            <section>
              <h4>Codex CLI</h4>
              <pre><code>$env:MSHELL_MCP_TOKEN = '&lt;MShell MCP Token&gt;'
codex mcp add mshell --url {{ endpoint }} --bearer-token-env-var MSHELL_MCP_TOKEN
codex mcp list</code></pre>
            </section>

            <div class="mcp-guide-actions">
              <el-button type="primary" plain @click="openClientConfig">
                前往客户端配置
              </el-button>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane label="工具与流程" name="tools">
          <div class="mcp-guide-content">
            <section>
              <h4>可用工具</h4>
              <div class="mcp-guide-table-wrap">
                <table class="mcp-guide-table">
                  <thead>
                    <tr>
                      <th>工具</th>
                      <th>作用</th>
                      <th>权限要求</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><code>list_ssh_sessions</code></td>
                      <td>列出已连接会话</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>get_ssh_connection_status</code></td>
                      <td>读取连接状态</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>list_remote_files</code></td>
                      <td>列出远程目录</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>read_remote_file</code></td>
                      <td>读取 UTF-8 文本</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>execute_readonly_command</code></td>
                      <td>执行白名单查询命令</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>discover_database_targets</code></td>
                      <td>发现数据库和应用候选目标</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>query_database</code></td>
                      <td>查询数据库数据、表结构和日志记录</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>get_server_metrics</code></td>
                      <td>读取 CPU、内存、磁盘和负载</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>list_listening_ports</code></td>
                      <td>列出监听端口与进程</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>get_firewall_status</code></td>
                      <td>读取防火墙状态与规则</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>get_fail2ban_status</code></td>
                      <td>读取 Fail2Ban 状态与封禁</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>get_security_overview</code></td>
                      <td>汇总服务器安全概况</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>list_containers</code></td>
                      <td>列出 Docker 容器</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>stat_remote_file</code></td>
                      <td>读取远程文件属性</td>
                      <td>全部模式</td>
                    </tr>
                    <tr>
                      <td><code>write_remote_file</code></td>
                      <td>创建或完整覆盖文本文件</td>
                      <td>确认或执行</td>
                    </tr>
                    <tr>
                      <td><code>execute_command</code></td>
                      <td>执行可能修改服务器的命令</td>
                      <td>确认或执行</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h4>推荐调用流程</h4>
              <ol>
                <li>
                  调用 <code>list_ssh_sessions</code>，让用户确认目标 <code>connectionId</code>。
                </li>
                <li>日常操作使用“确认”，每个写入工具调用都由 MShell 弹窗批准。</li>
                <li>明确授权的连续任务可以临时切换为“执行”。</li>
                <li>重要配置建议先读取旧内容或备份。</li>
                <li>写入完成后重新读取文件或执行查询，验证实际结果。</li>
                <li>任务完成后切回“查询”。</li>
              </ol>
            </section>

            <section>
              <h4>查询示例</h4>
              <pre><code>先调用 list_ssh_sessions，并让我确认 connectionId。
确认后调用 execute_readonly_command 执行 df -h。
读取 output 并总结磁盘使用情况，不要修改服务器。</code></pre>
            </section>
            <section>
              <h4>数据库查询</h4>
              <pre><code>先调用 discover_database_targets(connectionId)。
如果返回多个数据库或应用容器，列出候选并让我确认目标。
确认后，把目标中的 engine、container、host、port、database、username、systemUser 原样传给 query_database。
不要根据活动连接、名称或列表顺序猜测数据库。</code></pre>
              <p>
                支持 MySQL、MariaDB、PostgreSQL、SQLite、MongoDB、Redis、SQL Server 和
                Oracle；SQLite 的 database 使用远程绝对文件路径。MongoDB 使用包含
                operation、collection、filter 等字段的 JSON 请求；Redis 使用包含 command 和 args
                的 JSON 请求，并只允许只读命令。发现器会尝试使用当前 SSH
                账号已配置的非交互认证枚举宿主机数据库，并限量查找常用应用目录中的 SQLite
                文件。服务器或容器内需有对应数据库客户端及 GNU
                timeout，并提前配置只读账号认证。数据库查询在三种模式下始终只读，默认最多 200
                行，可用 LIMIT/OFFSET 分页；修改仍需使用 execute_command。发现结果只是候选，
                多站点或多数据库服务器必须由用户确认真实业务目标。切换为“确认”或“执行”不会绕过
                数据库认证；认证失败时，需要在远程主机或容器中配置数据库客户端可用的非交互只读认证，
                MCP 不接收明文数据库密码。
              </p>
            </section>
          </div>
        </el-tab-pane>

        <el-tab-pane label="写入规则" name="write">
          <div class="mcp-guide-content">
            <section>
              <h4>三档权限</h4>
              <ul>
                <li>
                  查询：<code>write_remote_file</code> 和 <code>execute_command</code> 被拒绝。
                </li>
                <li>确认：查询直接执行；每个写入工具调用会暂停，用户批准后继续。</li>
                <li>执行：查询和写入直接执行，适合已经明确授权的连续任务；只读查询白名单仍然生效。</li>
                <li>切回“查询”会取消仍在等待或执行中的写请求；已经在远程服务器完成的操作无法自动回滚。</li>
                <li>确认弹窗被拒绝、关闭或等待超过 2 分钟，本次写入会取消。</li>
                <li>数据库查询在三档权限下都保持只读，不提供数据库写入工具。</li>
                <li>设置会保存在本机，重启 MShell 后仍保持上次状态。</li>
                <li>完成写入后建议切回“查询”，减少 Token 泄露后的影响范围。</li>
              </ul>
            </section>

            <section>
              <h4>写文件</h4>
              <pre><code>切换为“确认”或“执行”后，调用 write_remote_file：
filePath=/etc/example.conf
content=&lt;完整文件内容&gt;</code></pre>
              <ul>
                <li>单次最多写入 1 MiB UTF-8 文本。</li>
                <li>目标已存在时会完整覆盖，不是局部补丁。</li>
                <li>写入前应保留旧内容或创建备份，避免覆盖后无法恢复。</li>
              </ul>
            </section>

            <section>
              <h4>修改命令</h4>
              <pre><code>切换为“确认”或“执行”后，调用 execute_command：
command=systemctl restart nginx
读取返回的 output，并且不要执行其他命令。</code></pre>
              <ul>
                <li>修改命令不经过查询白名单，可以执行删除、覆盖、安装和服务重启。</li>
                <li>命令最长 8000 个字符，默认超时 20 秒，最大 120 秒。</li>
                <li>超时或客户端断开不代表远程进程已经回滚。</li>
              </ul>
            </section>
          </div>
        </el-tab-pane>

        <el-tab-pane label="故障排查" name="troubleshooting">
          <div class="mcp-guide-content">
            <section>
              <h4>常见问题</h4>
              <div class="mcp-guide-table-wrap">
                <table class="mcp-guide-table">
                  <thead>
                    <tr>
                      <th>现象</th>
                      <th>处理方式</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>没有 MShell 工具</td>
                      <td>确认服务运行，完全重启 Agent 并新建任务。</td>
                    </tr>
                    <tr>
                      <td>401 Unauthorized</td>
                      <td>检查标头是否为 <code>Bearer &lt;Token&gt;</code>，令牌是否已更新。</td>
                    </tr>
                    <tr>
                      <td>没有 SSH 会话</td>
                      <td>MShell 只返回状态为“已连接”的会话。</td>
                    </tr>
                    <tr>
                      <td>写入被拒绝</td>
                      <td>将权限切换为“确认”并批准操作，或切换为“执行”。</td>
                    </tr>
                    <tr>
                      <td>查询命令被拒绝</td>
                      <td>查询工具不支持管道、重定向、脚本和修改类命令。</td>
                    </tr>
                    <tr>
                      <td>数据库认证失败</td>
                      <td>
                        在远程主机或容器中配置非交互只读认证后重新发现目标；切换为“确认”或“执行”不能代替数据库凭据。
                      </td>
                    </tr>
                    <tr>
                      <td>命令超时</td>
                      <td>缩小查询范围，或在允许范围内提高 <code>timeoutMs</code>。</td>
                    </tr>
                    <tr>
                      <td>输出被截断</td>
                      <td>检查 <code>truncated</code>，并使用更精确的过滤或分页参数。</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h4>安全处理</h4>
              <ul>
                <li>MCP Token 出现在截图、日志或聊天中时，立即在本页重新生成。</li>
                <li>不要通过端口转发、反向代理或内网穿透暴露本机 MCP 端口。</li>
                <li>高风险操作后检查审计日志，并验证服务、配置和新连接是否正常。</li>
              </ul>
            </section>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'

defineProps<{
  modelValue: boolean
  endpoint: string
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'open-client-config'): void
}>()

const activeTab = ref('setup')

const openClientConfig = () => {
  emit('update:modelValue', false)
  emit('open-client-config')
}
</script>

<style scoped>
.mcp-guide-dialog {
  max-width: calc(100vw - 32px);
}

.mcp-guide {
  display: flex;
  min-width: 0;
  max-height: 74vh;
  flex-direction: column;
  gap: var(--spacing-md);
}

.mcp-guide-tabs {
  min-width: 0;
}

.mcp-guide-tabs :deep(.el-tabs__header) {
  margin-bottom: var(--spacing-md);
}

.mcp-guide-tabs :deep(.el-tabs__nav-wrap) {
  overflow-x: auto;
}

.mcp-guide-tabs :deep(.el-tabs__content) {
  overflow: visible;
}

.mcp-guide-content {
  display: flex;
  max-height: calc(74vh - 126px);
  flex-direction: column;
  gap: var(--spacing-lg);
  overflow-y: auto;
  padding-right: var(--spacing-sm);
}

.mcp-guide-content section {
  padding-bottom: var(--spacing-lg);
  border-bottom: 1px solid var(--border-light);
}

.mcp-guide-content section:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.mcp-guide-content h4 {
  margin: 0 0 var(--spacing-sm);
  color: var(--text-primary);
  font-size: var(--text-md);
  font-weight: 700;
  letter-spacing: 0;
}

.mcp-guide-content p,
.mcp-guide-content li {
  color: var(--text-secondary);
  font-size: var(--text-sm);
  line-height: 1.75;
}

.mcp-guide-content p {
  margin: var(--spacing-sm) 0 0;
}

.mcp-guide-content ol,
.mcp-guide-content ul {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-xs);
  margin: 0;
  padding-left: var(--spacing-xl);
}

.mcp-guide-content code {
  padding: 2px 5px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--bg-tertiary);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 12px;
}

.mcp-guide-content pre {
  overflow-x: auto;
  margin: 0;
  padding: var(--spacing-md);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  background: var(--terminal-bg, #101418);
  color: var(--terminal-foreground, #e7eef7);
}

.mcp-guide-content pre code {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  line-height: 1.65;
  white-space: pre;
}

.mcp-guide-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--border-light);
}

.mcp-guide-table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  color: var(--text-secondary);
  font-size: var(--text-sm);
  table-layout: fixed;
}

.mcp-guide-table th,
.mcp-guide-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-light);
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}

.mcp-guide-table th {
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-weight: 700;
}

.mcp-guide-table tr:last-child td {
  border-bottom: 0;
}

.mcp-guide-table th:first-child,
.mcp-guide-table td:first-child {
  width: 32%;
}

.mcp-guide-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-sm);
}

@media (max-width: 640px) {
  .mcp-section-header {
    align-items: flex-start;
  }

  .mcp-guide {
    max-height: 78vh;
  }

  .mcp-guide-content {
    max-height: calc(78vh - 126px);
    padding-right: 2px;
  }

  .mcp-guide-table {
    min-width: 600px;
  }
}
</style>
