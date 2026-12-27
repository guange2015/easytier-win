import { expect, open, test } from "nsh/test";
import { decodeProfile, encodeProfile } from "./src/profile";
import { addressArgs, addressError, connected, identity, readPeers, validate } from "./src/network";

const form = { name: "lab", secret: 'x"y\\z', endpoint: "tcp://example.com:11010" };

test("only persist a secret when explicitly requested", () => {
  const saved = { ...form, ipv4: "10.42.0.4" };
  expect(encodeProfile(saved, false)).not.toContain('"secret"');
  expect(decodeProfile(encodeProfile(saved, false))).toEqual({ ...saved, secret: "" });
  expect(decodeProfile(encodeProfile(saved, true))).toEqual(saved);
  expect(() => decodeProfile('{"name":42}')).toThrow();
});

test("static and automatic addresses never overlap", () => {
  expect(addressArgs("  ")).toEqual(["--dhcp"]);
  expect(addressArgs(" 10.42.0.4 ")).toEqual(["--ipv4", "10.42.0.4"]);
  expect(validate({ ...form, ipv4: "10.42.0.4" })).toBe("");
  for (const ipv4 of ["10.42.0.256", "127.0.0.1", "--no-tun", "10.42.1"])
    expect(validate({ ...form, ipv4 })).not.toBe("");
});

test("network errors are classified without exposing raw logs", () => {
  const error = addressError("DHCP apply failed err=Failed to create adapter (os error 5) secret=sample");
  expect(error).toContain("拒绝");
  expect(error).not.toContain("sample");
  expect(addressError("tun device error: failed to create adapter")).toContain("Wintun");
  expect(addressError("DHCP apply failed")).toContain("虚拟网卡");
  expect(addressError("dhcp ip changed")).toBe(undefined);
});

test("validate the form before starting EasyTier", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  expect(app.texts()).toContain("未连接");
  await app.press("connect");
  expect(app.texts()).toContain("请输入网络名称");
  await app.type("name", "lab");
  await app.press("connect");
  expect(app.texts()).toContain("请输入网络密钥");
  await app.type("secret", "example");
  await app.type("endpoint", "udp://bad:65536");
  await app.press("connect");
  expect(app.texts()).toContain("请输入有效的节点地址，例如 udp://example.com:11010");
  expect(app.shows("disconnect")).toBe(false);
});

test("hiding and reopening preserves the form", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  await app.type("name", "office");
  await app.press("tray");
  expect(app.window("main").state()?.visible).toBe(false);
  await app.reopen();
  expect(app.window("main").state()?.visible).toBe(true);
  expect(app.value("name")).toBe("office");
  await app.window("main").pressClose();
  expect(app.window("main").state()?.visible).toBe(false);
});

test("TOML escapes quotes and rejects control characters", () => {
  expect(validate(form)).toBe("");
  expect(identity(form)).toContain('network_secret = "x\\"y\\\\z"');
  expect(validate({ ...form, secret: "bad\nkey" })).not.toBe("");
  expect(validate({ ...form, endpoint: "--config-file" })).not.toBe("");
  expect(validate({ ...form, endpoint: "udp://[::1]:11010" })).toBe("");
});

test("local address and remote peers must both be present", () => {
  const local = { id: "1", cost: "Local", ipv4: "10.42.0.2" };
  const peer = { id: "2", cost: "p2p", hostname: "office", lat_ms: "0.25" };
  expect(connected(readPeers(JSON.stringify([local])))).toBe(false);
  expect(connected(readPeers(JSON.stringify([{ ...local, ipv4: "-" }, peer])))).toBe(false);
  const data = readPeers(JSON.stringify([peer, local]));
  expect(connected(data)).toBe(true);
  expect(data.peers.length).toBe(1);
  expect(data.peers[0].hostname).toBe("office");
  expect(data.peers[0].lat_ms).toBe("0.25");
  expect(data.local.ipv4).toBe("10.42.0.2");
  expect(() => readPeers("[]")).toThrow();
  expect(() => readPeers("bad data")).toThrow();
});
