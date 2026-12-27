import { appInfo } from "nsh";
import process, { type ChildProcess } from "process";
import { mkdir, readFile, writeFile, rename, unlink, readdir } from "fs/promises";
import { encodeProfile, decodeProfile } from "./profile";
import { type Credentials, type Snapshot, identity, readPeers, addressArgs, addressError, hasAddress } from "./network";

export type State = { running: boolean; data?: Snapshot; message?: string; ipIssue?: string };
const dev = appInfo().development;
const bin = dev ? "" : "asset:/runtime/";
const CLI = bin + "easytier-cli.exe";
const CORE = bin + "easytier-core.exe";
// NSH resolves this root relative to the installed bundle, even after relocation.
const cwd = dev ? "${dataDir}" : "${pluginDir}/config";
const profile = cwd + "/connection.json";

export async function loadProfile() {
  try {
    return decodeProfile(await readFile(profile, "utf8"));
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return;
    throw e;
  }
}

async function saveProfile(form: Credentials, remember: boolean) {
  const temp = profile + ".tmp";
  try {
    await writeFile(temp, encodeProfile(form, remember));
    await rename(temp, profile);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

// Recover only our own temporary profiles if Windows closed the app during startup.
async function clearStaleProfiles() {
  const files = await readdir(cwd).catch(() => []);
  for (const file of files) {
    if (file === "connection.json.tmp" || /^gui-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.toml$/i.test(file))
      await unlink(cwd + "/" + file).catch(() => {});
  }
}

export function createSession(publish: (state: State) => void) {
  const cleared = clearStaleProfiles();
  let current: Session | undefined;
  function stop(message?: string) {
    const session = current;
    current = undefined;
    publish({ running: false, message });
    return session?.dispose();
  }
  return {
    start(form: Credentials, remember = false) {
      if (current) return;
      publish({ running: true });
      current = new Session(publish, stop);
      void current.start(form, cleared, remember);
    },
    stop,
    refresh() { void current?.poll(); },
  };
}

// One owner per connection. Late results from an earlier process must never
// overwrite the state of a new connection, even across rapid reconnects.
class Session {
  private readonly instance = "gui-" + crypto.randomUUID();
  private readonly portal = "127.0.0.1:" + (24000 + Math.floor(Math.random() * 16000));
  private child?: ChildProcess;
  private timer?: number;
  private file?: string;
  private closed = false;
  private pending = false;
  private ready = false;
  private started = 0;
  private ipError?: string;
  private waitingSince?: number;
  private fixed = false;

  constructor(
    private publish: (state: State) => void,
    private fail: (message: string) => Promise<void> | undefined,
  ) {}

  private async removeFile() {
    if (!this.file) return;
    try {
      await unlink(this.file);
      this.file = undefined;
    } catch {
      // Retry on the next poll or when disconnecting.
    }
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.timer);
    this.child?.kill();
    return this.removeFile();
  }

  async start(form: Credentials, cleared: Promise<void>, remember: boolean) {
    let failure = "无法创建配置目录，请将程序解压到可写文件夹";
    try {
      await cleared;
      await mkdir(cwd, { recursive: true });
      if (this.closed) return;
      failure = dev ? "请检查 EasyTier 是否已加入 PATH" : "无法启动随包的 easytier-cli.exe，请重新完整解压";
      const check = await process.run(CLI, ["--version"], { cwd, timeoutMs: 4000 });
      if (this.closed) return;
      if (check.code !== 0) return this.fail(failure);
      failure = "无法写入配置，请检查配置目录的写入权限";
      await saveProfile(form, remember);
      if (this.closed) return;
      const fileName = this.instance + ".toml";
      const path = cwd + "/" + fileName;
      this.file = path;
      await writeFile(path, identity(form));
      if (this.closed) {
        await unlink(path).catch(() => {});
        return;
      }
      failure = dev ? "无法启动 easytier-core.exe" : "无法启动随包的 easytier-core.exe，请重新完整解压";
      this.fixed = !!form.ipv4?.trim();
      const child = process.spawn(CORE, [
        "--config-file", fileName, "--state-dir", ".", "--instance-name", this.instance,
        "--rpc-portal", this.portal, ...addressArgs(form.ipv4),
        "--no-listener", "--peers", form.endpoint.trim(),
      ], { cwd, lines: true });
      this.child = child;
      this.started = Date.now();
      let hint = "内核已退出，请检查节点地址、管理员权限和 wintun.dll";
      const inspect = (line: string) => {
        const issue = addressError(line);
        if (issue) this.ipError = issue;
        // Avoid displaying raw logs. The core may print sensitive configuration.
        if (/os error 5\)|access is denied|拒绝访问|wintun.*failed/i.test(line))
          hint = "虚拟网卡初始化失败，请用管理员权限运行并检查 wintun.dll";
        if (/os error 10048\)|address already in use/i.test(line))
          hint = "本地端口已被占用，请重新连接";
      };
      child.on("stderr", inspect).on("stdout", inspect).on("exit", () => {
        this.child = undefined;
        if (!this.closed) this.fail(this.ipError ?? hint);
      });
      this.timer = setTimeout(() => void this.poll(), 700);
    } catch {
      if (!this.closed) this.fail(failure);
      else await this.removeFile();
    }
  }

  async poll() {
    if (!this.child || this.closed || this.pending) return;
    clearTimeout(this.timer);
    this.pending = true;
    try {
      const result = await process.run(CLI, [
        "-p", this.portal, "-n", this.instance, "-o", "json", "peer", "list",
      ], { cwd, timeoutMs: 3000 });
      if (this.closed) return;
      if (result.code !== 0) throw new Error("RPC unavailable");
      const data = readPeers(result.stdout);
      this.ready = true;
      if (hasAddress(data)) {
        this.ipError = undefined;
        this.waitingSince = undefined;
      } else if (data.peers.length) {
        this.waitingSince ??= Date.now();
      } else {
        this.waitingSince = undefined;
      }
      const timeout = this.waitingSince != null && Date.now() - this.waitingSince >= 15000;
      const ipIssue = this.ipError ?? (timeout
        ? (this.fixed ? "固定 IP 尚未生效，请检查虚拟网卡和地址冲突"
          : "已发现节点，但本机仍无 IP。请检查虚拟网卡，或断开后填写空闲的固定 IP")
        : undefined);
      await this.removeFile();
      if (!this.closed) this.publish({
        running: true, data, ipIssue, message: this.file ? "临时配置尚未删除，正在重试" : undefined,
      });
    } catch {
      if (this.closed) return;
      if (this.ready) this.publish({ running: true, message: "暂时无法读取节点状态，正在重试" });
      else if (Date.now() - this.started >= 15000)
        this.fail("内核未能就绪，请检查管理员权限、虚拟网卡和 EasyTier 版本");
    } finally {
      this.pending = false;
      if (!this.closed) this.timer = setTimeout(() => void this.poll(), this.ready ? 3000 : 1000);
    }
  }
}
