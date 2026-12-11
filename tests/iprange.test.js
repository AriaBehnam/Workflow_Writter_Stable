// Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const R = require("../js/core/iprange.js");

test("IP ranges: single, last part, from-to, subnet, star, several", () => {
  assert.deepStrictEqual(R.parseRange("192.168.1.20").ips, ["192.168.1.20"]);
  const last = R.parseRange("192.168.1.1-254").ips;
  assert.strictEqual(last.length, 254);
  assert.strictEqual(last[0], "192.168.1.1");
  assert.strictEqual(last[253], "192.168.1.254");
  assert.deepStrictEqual(R.parseRange("10.0.0.254 - 10.0.1.1").ips, ["10.0.0.254", "10.0.0.255", "10.0.1.0", "10.0.1.1"]);
  const net = R.parseRange("192.168.5.0/24").ips;
  assert.strictEqual(net.length, 254);
  assert.strictEqual(net[0], "192.168.5.1");
  assert.strictEqual(net[253], "192.168.5.254");
  assert.deepStrictEqual(R.parseRange("172.16.0.9/32").ips, ["172.16.0.9"]);
  assert.strictEqual(R.parseRange("192.168.1.*").ips.length, 254);
  // several, doubles once, sorted
  assert.deepStrictEqual(R.parseRange("10.0.0.5, 10.0.0.1-3\n10.0.0.2").ips, ["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.5"]);
  // backwards is fine
  assert.deepStrictEqual(R.parseRange("10.0.0.3-1").ips, ["10.0.0.1", "10.0.0.2", "10.0.0.3"]);
});

test("IP ranges: mistakes and too many", () => {
  assert.strictEqual(R.parseRange("").ok, false);
  assert.match(R.parseRange("192.168.1.300").error, /not an IP address/);
  assert.match(R.parseRange("192.168.1.1-abc").error, /not a range/);
  assert.match(R.parseRange("10.0.0.0/8").error, /more than 4096/);
  assert.strictEqual(R.parseRange("10.0.0.0/20").ips.length, 4094);
});

test("IP ranges from a start box and an end box", () => {
  assert.strictEqual(R.parseStartEnd("192.168.1.1", "192.168.1.254").ips.length, 254);
  assert.deepStrictEqual(R.parseStartEnd("192.168.1.250", "254").ips, ["192.168.1.250", "192.168.1.251", "192.168.1.252", "192.168.1.253", "192.168.1.254"]);
  assert.deepStrictEqual(R.parseStartEnd("10.0.0.255", "10.0.1.1").ips, ["10.0.0.255", "10.0.1.0", "10.0.1.1"]);
  // no end: the start box as before
  assert.strictEqual(R.parseStartEnd("192.168.1.0/24", "").ips.length, 254);
  assert.match(R.parseStartEnd("192.168.1.0/24", "254").error, /must be one address/);
  assert.match(R.parseStartEnd("", "254").error, /start address/);
  assert.match(R.parseStartEnd("192.168.1.1", "x").error, /not an end address/);
});

test("ports: list, blocked by the browser, limits", () => {
  assert.deepStrictEqual(R.parsePorts("80, 443 8080").ports, [80, 443, 8080]);
  assert.match(R.parsePorts("22").error, /never connects/);
  assert.match(R.parsePorts("70000").error, /not a port/);
  assert.strictEqual(R.parsePorts("").ok, false);
  assert.match(R.parsePorts("80 81 82 83 84").error, /At most 4/);
});
