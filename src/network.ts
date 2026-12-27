export type Credentials = { name: string; secret: string; endpoint: string; ipv4?: string };

export function validate({ name, secret, endpoint, ipv4 }: Credentials): string {
  if (!name.trim()) return "请输入网络名称";
  if (!secret) return "请输入网络密钥";
  if (/[\x00-\x1f\x7f]/.test(name + secret)) return "名称和密钥不能包含控制字符";
  const target = /^(tcp|udp|wg|ws|wss|quic):\/\/(\[[\da-fA-F:]+\]|[a-zA-Z0-9._-]+):(\d{1,5})(\/[^\s]*)?$/.exec(endpoint.trim());
  if (!target || +target[3] < 1 || +target[3] > 65535) return "请输入有效的节点地址，例如 udp://example.com:11010";
  if (ipv4?.trim()) {
    const parts = ipv4.trim().split(".");
    if (parts.length !== 4 || parts.some(s => !/^(0|[1-9]\d{0,2})$/.test(s) || +s > 255)
      || +parts[0] === 0 || +parts[0] === 127 || +parts[0] >= 224)
      return "请输入有效的虚拟 IPv4，或留空自动分配";
  }
  return "";
}

export function addressArgs(ipv4?: string) {
  return ipv4?.trim() ? ["--ipv4", ipv4.trim()] : ["--dhcp"];
}

// After validation, JSON and TOML use the same escapes for these single-line strings.
export function identity({ name, secret }: Credentials) {
  return [
    "[network_identity]",
    "network_name = " + JSON.stringify(name.trim()),
    "network_secret = " + JSON.stringify(secret),
    "",
  ].join("\n");
}

export type Peer = {
  id: string; hostname: string; ipv4: string; cost: string; lat_ms: string;
  loss_rate: string; tunnel_proto: string; nat_type: string;
};

export type Snapshot = { local: Peer; peers: Peer[] };

export function readPeers(json: string): Snapshot {
  const rows: unknown = JSON.parse(json);
  if (!Array.isArray(rows)) throw new Error("Invalid peer response");
  const all = rows.map((row): Peer => {
    if (typeof row?.cost !== "string" || row.id == null) throw new Error("Missing peer data");
    const field = (key: string) => {
      const value = String(row[key] ?? "").trim();
      return !value || value === "-" ? "—" : value;
    };
    return {
      id: field("id"), hostname: field("hostname"), ipv4: field("ipv4"),
      cost: field("cost"), lat_ms: field("lat_ms"), loss_rate: field("loss_rate"),
      tunnel_proto: field("tunnel_proto"), nat_type: field("nat_type"),
    };
  });
  const local = all.find(p => p.cost.toLowerCase() === "local");
  if (!local) throw new Error("Waiting for local peer");
  return { local, peers: all.filter(p => p.id !== local.id) };
}

export function hasAddress(data: Snapshot) {
  return data.local.ipv4 !== "—" && data.local.ipv4 !== "0.0.0.0";
}

export function connected(data?: Snapshot) {
  return !!data && hasAddress(data) && data.peers.length > 0;
}

// Never render raw core output. It can include network configuration and secrets.
export function addressError(line: string): string | undefined {
  if (!/dhcp apply failed|tun device error|failed to create (?:native interface|adapter)|rust tun error|wintun.*(?:error|failed)|failed to (?:set interface config|reconcile TUN IPv4)|dhcp ip conflict/i.test(line))
    return;
  const code = /os error (\d+)/i.exec(line)?.[1];
  const suffix = code ? "（系统错误 " + code + "）" : "";
  if (code === "5" || /access is denied|拒绝访问|permission denied/i.test(line))
    return "Windows 拒绝配置虚拟网卡，请从托盘完全退出后以管理员身份重启" + suffix;
  if (/dhcp ip conflict|address already in use|地址冲突/i.test(line))
    return "虚拟 IP 冲突，请检查是否有其他设备使用同一地址" + suffix;
  if (/failed to create adapter|wintun|rust tun error|tun device error/i.test(line))
    return "虚拟网卡初始化失败，请检查 Wintun 驱动和网卡权限" + suffix;
  return "内核未能将 IP 应用到虚拟网卡，请检查网卡状态和地址配置" + suffix;
}
