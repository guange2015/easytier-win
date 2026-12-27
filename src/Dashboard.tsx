import { Image, Scroll, Text, View, signal, type Signal, type Accessor } from "nsh";
import { Input } from "nsh/base";
import { connected, validate, type Peer } from "./network";
import { loadProfile, type createSession, type State } from "./session";
import logo from "../assets/icon.svg";
import empty from "../assets/empty.svg";
import refreshIcon from "../assets/refresh.svg";

export function statusText(s: State) {
  if (!s.running) return "未连接";
  if (s.ipIssue) return "IP 未就绪";
  if (!s.data) return s.message ? "重试中" : "连接中";
  if (!s.data.peers.length) return "等待节点";
  return connected(s.data) ? "已连接" : "分配 IP 中";
}

function Field(props: { id: string; label: string; hint: string; value: Signal<string>; submit?: () => void }) {
  const focused = signal(false);
  return (
    <View class="flex-1 gap-1.5">
      <Text class="text-[13px] font-medium text-[#384960]">{props.label}</Text>
      <Input testID={props.id} accessibilityLabel={props.label} value={props.value()}
        onChange={e => props.value.set(e.value)} placeholder={props.hint}
        masked={props.id === "secret"} autoCorrect={false}
        onFocus={() => focused.set(true)} onBlur={() => focused.set(false)}
        onSubmit={() => props.submit?.()}
        class="h-10 rounded-lg border bg-white px-3 text-[14px] text-[#142439]"
        style={{ borderColor: focused() ? "#3069ef" : "#ced8e6", placeholderColor: "#8a98ab" }} />
    </View>
  );
}

function Metric(props: { label: string; value: string }) {
  return (
    <View class="flex-1 gap-1.5">
      <Text class="text-[12px] text-[#65778f]">{props.label}</Text>
      <Text class="line-clamp-1 text-[16px] font-semibold text-[#15243a]">{props.value}</Text>
    </View>
  );
}

function Row(props: { peer?: Peer }) {
  const peer = props.peer;
  const values = peer ? [
    peer.hostname === "—" ? peer.id : peer.hostname, peer.ipv4,
    peer.cost.toLowerCase() === "p2p" ? "直连" : peer.cost,
    peer.tunnel_proto.toUpperCase(), peer.lat_ms === "—" ? "—" : peer.lat_ms + " ms", peer.loss_rate,
  ] : ["主机名", "虚拟 IP", "连接方式", "协议", "延迟", "丢包率"];
  return (
    <View class="flex-row items-center px-5 border-b border-[#edf1f6]"
      style={{ height: peer ? 46 : 36, backgroundColor: peer ? "#ffffff" : "#f7f9fc" }}>
      {values.map((value, i) => (
        <View style={{ flex: [1.7, 1.5, 1, 0.9, 1, 0.8][i] }}>
          <Text class="line-clamp-1" style={{ fontSize: peer ? 13 : 12,
            color: peer ? (value === "直连" ? "#087e58" : "#243755") : "#62748b",
            textAlign: i >= 4 ? "right" : "left" }}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

type Props = {
  state: Accessor<State>;
  session: ReturnType<typeof createSession>;
  hide: () => void;
};

export function Dashboard(props: Props) {
  const { state, session, hide } = props;
  const name = signal("");
  const secret = signal("");
  const endpoint = signal("");
  const ipv4 = signal("");
  const remember = signal(false);
  const error = signal("");
  let loading = true;
  void loadProfile().then(saved => {
    if (!saved || name() || endpoint() || ipv4() || secret()) return;
    name.set(saved.name);
    endpoint.set(saved.endpoint);
    ipv4.set(saved.ipv4 ?? "");
    secret.set(saved.secret);
    remember.set(!!saved.secret);
  }).catch(() => {
    error.set("无法读取上次配置，重新填写并连接后将保存新配置");
  }).finally(() => { loading = false; });
  const peers = () => state().data?.peers ?? [];
  const local = () => state().data?.local;
  const tone = () => connected(state().data) ? "#07865d" : state().running ? "#b2680c" : "#607086";
  function connect() {
    if (loading || state().running) return;
    const form = { name: name(), secret: secret(), endpoint: endpoint(), ipv4: ipv4() };
    error.set(validate(form));
    if (!error()) session.start(form, remember());
  }
  return (
    <View class="flex-1 bg-[#f3f6fb] px-6">
      <View class="h-[76px] flex-row items-center gap-3">
        <Image src={logo} class="h-9 w-9" />
        <Text class="text-[23px] font-bold text-[#172843]">EasyTier</Text>
        <View class="flex-1" />
        <View class="flex-row items-center rounded-full px-3 py-1.5 gap-2"
          style={{ backgroundColor: connected(state().data) ? "#dcf6ea" : state().running ? "#fff0d8" : "#e5ebf4" }}>
          <View class="w-2 h-2 rounded-full" style={{ backgroundColor: tone() }} />
          <Text class="text-[13px] font-medium" style={{ color: tone() }}>{statusText(state())}</Text>
        </View>
      </View>
      <View class="bg-white rounded-2xl border border-[#dde5f0] p-5 gap-4">
        {state().running ? (
          <View class="gap-5">
            <View class="flex-row items-center gap-4">
              <View class="flex-1 gap-1">
                <Text class="line-clamp-1 text-[19px] font-semibold text-[#182c4a]">{name().trim()}</Text>
                <Text class="line-clamp-1 text-[13px] text-[#677990]">{endpoint().trim()}</Text>
              </View>
              <View role="button" testID="disconnect" onPress={() => session.stop()}
                class="h-10 w-[134px] cursor-pointer items-center justify-center rounded-lg border border-[#f0caca] bg-[#fff7f7] hover:bg-[#ffecec]">
                <Text class="text-[14px] font-medium text-[#cb4141]">断开连接</Text>
              </View>
            </View>
            <View class="flex-row gap-4 border-t border-[#edf1f6] pt-4">
              <Metric label="本机虚拟 IP" value={local()?.ipv4 ?? "—"} />
              <Metric label="主机名" value={local()?.hostname ?? "—"} />
              <Metric label="NAT 类型" value={local()?.nat_type ?? "—"} />
              <Metric label="直连节点" value={String(peers().filter(p => p.cost.toLowerCase() === "p2p").length)} />
            </View>
          </View>
        ) : (
          <View class="gap-3.5">
            <View class="flex-row gap-4">
              <Field id="name" label="网络名称" hint="输入网络名称" value={name} />
              <Field id="secret" label="网络密钥" hint="输入网络密钥" value={secret} />
            </View>
            <View class="flex-row items-end gap-4">
              <View class="flex-[1.65] flex-row">
                <Field id="endpoint" label="接入节点" hint="tcp://example.com:11010" value={endpoint} submit={connect} />
              </View>
              <Field id="ipv4" label="本机虚拟 IPv4（可选）" hint="留空自动分配" value={ipv4} submit={connect} />
              <View role="button" testID="connect" onPress={connect}
                class="w-[134px] h-10 cursor-pointer rounded-lg bg-[#2962e8] hover:bg-[#1d52cc] active:bg-[#1747b5] items-center justify-center">
                <Text class="text-[14px] text-white font-semibold">连接网络</Text>
              </View>
            </View>
          </View>
        )}
        {(error() || state().message) ? <Text class="text-[13px] text-[#be3c36]">{error() || state().message}</Text> : null}
        {state().ipIssue ? <Text class="text-[13px] text-[#be3c36]">{state().ipIssue}</Text> : null}
      </View>
      <View class="flex-1 mt-4 rounded-2xl border border-[#dde5f0] bg-white overflow-hidden">
        <View class="flex-row items-center gap-2 px-5 h-[54px]">
          <Text class="text-[16px] font-semibold text-[#172843]">对等节点</Text>
          <View class="px-2 py-0.5 rounded-md bg-[#ebf1ff]">
            <Text class="font-semibold text-[12px] text-[#315fc9]">{peers().length}</Text>
          </View>
          <View class="flex-1" />
          {state().running ? (
            <View role="button" testID="refresh" onPress={() => session.refresh()}
              class="flex-row items-center cursor-pointer hover:bg-[#f1f5fb] rounded-md px-2 py-1.5 gap-1.5">
              <Image src={refreshIcon} class="h-4 w-4" />
              <Text class="text-[13px] text-[#496181]">刷新</Text>
            </View>
          ) : null}
        </View>
        <Row />
        {peers().length ? (
          <Scroll class="flex-1">{peers().map(peer => <Row peer={peer} />)}</Scroll>
        ) : (
          <View class="flex-1 items-center justify-center gap-2">
            <Image src={empty} class="w-[126px] h-[56px]" />
            <Text class="text-[14px] font-medium text-[#516682]">
              {state().running ? "正在查找对等节点" : "连接后将在这里显示对等节点"}
            </Text>
            {state().data ? <Text class="text-[12px] text-[#73839a]">若长时间没有节点，请检查接入地址和网络密钥</Text> : null}
          </View>
        )}
      </View>
      <View class="h-12 flex-row items-center justify-between">
        {state().running ? <Text class="text-[12px] text-[#64758c]">每 3 秒自动刷新</Text> : (
          <View testID="remember" role="checkbox" accessibilityState={{ checked: remember() }}
            onPress={() => remember.update(v => !v)} class="flex-row items-center gap-2 py-2 cursor-pointer">
            <View class="w-4 h-4 rounded border items-center justify-center"
              style={{ backgroundColor: remember() ? "#2962e8" : "#ffffff", borderColor: remember() ? "#2962e8" : "#9babc0" }}>
              {remember() ? <Text class="text-white text-[12px] font-semibold">✓</Text> : null}
            </View>
            <Text class="text-[13px] text-[#516682]">记住密钥（明文保存在便携目录）</Text>
          </View>
        )}
        <View role="button" testID="tray" onPress={hide} class="py-2 cursor-pointer">
          <Text class="text-[13px] text-[#355eba]">最小化到托盘</Text>
        </View>
      </View>
    </View>
  );
}
