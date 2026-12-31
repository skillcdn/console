import { describe, expect, it } from "vitest";
import { redactorOf, WITHHELD } from "./redact.js";
import { secretsIn, tellingParts } from "./secret-forms.js";
import { drawn as drawnNumbers } from "./testing/drawn.js";
import {
  credentialsDrawn,
  charsDrawn as drawn,
  HEX,
  LETTERS_AND_DIGITS,
} from "./testing/secrets-drawn.js";

/** Values somebody keeps in a store that a sentence may hold as well: nothing holds one back. */
const PLAIN: readonly string[] = [
  // Words, switches and numbers.
  "true",
  "false",
  "none",
  "production",
  "internationalization",
  "8080",
  "443",
  "123456789012",
  "600000000000000001",
  "+82-10-0000-0000",
  "1.25.3",
  "v2.10.0-beta.4",
  "2026-12-31",
  "2026-12-31T10:00:00Z",
  "Asia/Seoul",
  "ko-KR",
  // Names: of people, accounts, places, models, things.
  "mira",
  "mira.kim",
  "mira.kim2026",
  "agent-mira-01",
  "Mira Kim",
  "ACME-2345",
  "acme-prod-backups-2026",
  "projectOwnerId",
  "ProductionWorkspace",
  "MAX_RETRY_COUNT",
  "U0123ABCD",
  "C0123ABCD45",
  "ap-northeast-2",
  "claude-opus-4-1-20250805",
  "gpt-5-codex-2026-01-01",
  "#release-notes-2026",
  "@acme/widgets2",
  "arn:aws:iam::123456789012:role/deploy",
  // Hosts, addresses, paths.
  "localhost:8080",
  "db.internal",
  "db-1.prod.example.com:5432",
  "d1a2b3c4d5e6f7.cloudfront.example.net",
  "192.168.100.12:5432",
  "2001:db8:85a3::8a2e:370:7334",
  "mira42@example.com",
  "mira.kim+alerts2@mail.example.co.kr",
  "https://console.example.com",
  "https://console.example.com/agents/mira/settings?tab=2",
  "postgres://app@db.internal:5432/board",
  "ssh://git@git.example.com:2222/acme/widgets.git",
  "/home/agent42/desk/.claude",
  "C:\\Users\\mira2\\AppData\\Local\\Temp",
  "~/desk2/notes/2026-12-31.md",
  "logs/2026/12/*.txt",
  // Korean, and other words that are not English.
  "운영",
  "서울 지사 계정",
  "비밀번호",
  "오전10시30분에만나요",
  "릴리즈노트2026년12월",
  "Zugangsberechtigung",
  "équipe-données-2026",
  // Ids: a UUID, a machine's, a cloud's, a container's, a short one in hexadecimal.
  "0197f3a2-6c1e-7b44-9d0f-3a5c8e21b7d6",
  "0197F3A2-6C1E-7B44-9D0F-3A5C8E21B7D6",
  "https://login.example.com/0197f3a2-6c1e-7b44-9d0f-3a5c8e21b7d6/oauth2/v2.0",
  "DESKTOP-7K2J9QX",
  "ip-10-0-3-12.ap-northeast-2.compute.internal",
  "i-0a1b2c3d4e5f67890",
  "vpc-0f9e8d7c6b5a43210",
  "507f1f77bcf86cd799439011",
  "web-7d9f8b6c5d-x2k4j",
  "srv7k2j9qx4m1p",
  "acme-prod-web-a1b2c3",
  "registry.example.com/team/app:2026-12-31-a1b2c3d",
  "nginxapp-7d9f8b6c5d-x2k4j-frontend-2b3c",
  "e2006a7b8",
  // Addresses and mail addresses with what a browser or a service wrote into them.
  "https://wiki.example.com/%EC%9A%B4%EC%98%81/2026%EB%85%84/%EA%B3%84%ED%9A%8D2",
  "https://wiki.example.com/search?q=%EC%9A%B4%EC%98%81+2026&page=2",
  "mira.kim2%40example.com",
  "https://mail.example.com/?to=mira.kim2%40example.com",
  "agent-mira7k2jQ9xL4%40example.com",
  "agent-mira7k2j9@example.com",
  "mailto:aB3xY7aB3xY7@example.com",
  "MAIL_FROM=aB3xY7aB3xY7@example.com",
  "firebase-adminsdk-x1y2z@acme-prod-2.iam.gserviceaccount.com",
  // Hosts as they are spelled besides: in capitals, with an underscore, a star, the root's dot.
  "DB-1A2B3C4D5E.PROD.EXAMPLE.COM:5432",
  "my_app2_db1.prod2.example.com",
  "aB3xY7aB3xY7.apps2.example.com",
  "aB3xY7aB3xY7.apps2.example.com.",
  "*.apps2.example.com",
  // Names in a program, however many words they have, and what a file of settings is keyed by.
  "myWebAppStagingDatabase",
  "accessTokenExpiresAtSeconds",
  "restAgentSecretInputSchema",
  "createS3BlobStore",
  "oauth2ClientSecretV2",
  '{"accessTokenExpiresAtSeconds":3600,"useV2ApiForTeams":true}',
  "^1.10.0-beta4",
  "$BASE_URL_V2",
  "$HOME/desk2",
  "AT&T-2026-report",
  "TENANT=0197f3a2-6c1e-7b44-9d0f-3a5c8e21b7d6\nWIKI=https://wiki.example.com/%EC%9A%B4%EC%98%81\nHOST=DESKTOP-7K2J9QX\nVERSION=^1.10.0-beta4\n",
  // Signs among them as a sentence, a sum, a pattern and a list of settings have them.
  "https://a.example.com/?A=1&b=C2&d=E3#F4",
  "Q&A2026!",
  "R&D2팀!",
  "Ticket#2026-1234",
  "US$2,500.00/month",
  "50%off2026",
  "C++17/C++20",
  "*/15 9-18 * * 1-5",
  "%Y-%m-%dT%H:%M:%SZ",
  "2026-12-31T10:00:00.123456789+09:00",
  "version>=1.2.3!=1.2.5",
  "if(a1!=b2)return1",
  "^[A-Za-z0-9._-]{1,64}$",
  '"Apache-2.0",',
  "[INFO2]{host1}<a2@b3.example.com>",
  "@types/node@24.3.1(typescript@5.9.2)",
  "user=mira;host=db2.internal;port=5432;ssl=true",
  "Server=tcp:acme-sql2.example.com,1433;Database=Board2;User=app2",
  // Lines of a file of settings, a name in capitals ahead of a list in small letters.
  "NO_PROXY=localhost,127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16",
  "RETRY=1s,5s,30s",
  "TTL=1h,24h,7d",
  "HOURS=09:00-18:00,Mon-Fri",
  "SCALES=1x,2x,3x",
  "WEIGHTS=a:0.1,b:0.2,c:0.7",
  "FEATURE_FLAGS=newUi=1,betaApi=0",
  "AllowedIPs=0.0.0.0/0,::/0",
  "AllowedIPs=10.0.0.0/8,fd00::/8",
  "SHARDS=a1|b2|c3|d4",
  "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
  // Initials, templates, patterns, calls and Korean, their signs as close as a password's.
  "Q&A,F&B,R&D,a",
  "{Name}:{Id}:{Seq}",
  "서울A1,b2#C3(d4)",
  "(\\d+)x(\\d+)Px",
  "new_A().b1().c2()",
  // Sentences and settings nothing of which is a key.
  "the shared inbox of the support team",
  "Seoul, Teheran-ro 12, 3F",
  "PORT=8080\nLOG_LEVEL=debug\nREGION=ap-northeast-2\n",
  '{"host":"mail.example.com","port":993,"user":"mira@example.com"}',
];

describe("which values of a store are looked for", () => {
  it("is none that a sentence may hold: a word, a number, a name, a host, an address, a path", () => {
    expect(PLAIN.length).toBeGreaterThanOrEqual(50);
    for (const value of PLAIN) {
      expect(tellingParts(value), value).toEqual([]);
      const text = `우리 설정은 ${value} 입니다. It is ${value}.`;
      expect(secretsIn(text, [{ name: "it", value }]), value).toEqual([]);
    }
  });

  it("is a key, a token and a password with a sign, each whole", () => {
    for (const value of [
      drawn(16, LETTERS_AND_DIGITS, 1),
      drawn(40, LETTERS_AND_DIGITS, 2),
      drawn(64, HEX, 3),
      drawn(32, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", 4),
      `${drawn(20, LETTERS_AND_DIGITS, 5)}-${drawn(20, LETTERS_AND_DIGITS, 6)}_x`,
      ["Quiet", "River", "2026!"].join("-"),
      ["a1$", "b2%", "c3^", "d4&"].join(""),
      // Signs an address is parted by among them: whole, and without the setting's name.
      ["aB3#", "kL9@", "mN2&", "pQ7"].join(""),
      // One that begins as JSON does and is none, and one that begins as a setting does and is none.
      ["[aB3#", "kL9@", "mN2&", "pQ7"].join(""),
      ["{aB3#", "kL9@", "mN2&", "pQ7"].join(""),
      ["aB3=", "kL9@", "m#2&"].join(""),
    ]) {
      expect(tellingParts(value), value).toEqual([value]);
      expect(tellingParts(`PASSWORD=${value}`), value).toEqual([value]);
    }
  });

  it("is a key of any shape its makers give it, by a part of it at the least", () => {
    const small = "abcdefghijklmnopqrstuvwxyz";
    const base64 = `${LETTERS_AND_DIGITS}+/`;
    const url = `${LETTERS_AND_DIGITS}-_`;
    const letters = LETTERS_AND_DIGITS.slice(0, 52);
    for (const value of [
      // As services give one: in hexadecimal, in letters of one case, in base64, in base32.
      drawn(32, HEX, 60),
      drawn(40, HEX, 61).toUpperCase(),
      drawn(30, `${small}0123456789`, 62),
      drawn(40, base64, 63),
      `${drawn(86, base64, 64)}==`,
      drawn(43, url, 65),
      drawn(40, letters, 66),
      // In pieces, of which one tells: signed, with an id ahead, in an address.
      `pat${drawn(14, LETTERS_AND_DIGITS, 67)}.${drawn(64, HEX, 68)}`,
      `SG.${drawn(22, url, 69)}.${drawn(43, url, 70)}`,
      `${"sk"}_live_${drawn(24, LETTERS_AND_DIGITS, 71)}`,
      `600000001:${drawn(35, url, 72)}`,
      [36, 120, 43].map((length, at) => drawn(length, url, 73 + at)).join("."),
      `https://hooks.example.com/services/T0ACME/B0ACME/${drawn(24, LETTERS_AND_DIGITS, 76)}`,
      `https://${drawn(32, HEX, 77)}@errors.example.com/42`,
      `https://x-token:${drawn(40, LETTERS_AND_DIGITS, 78)}@git.example.com/acme/widgets.git`,
      // An id a service draws as it draws a key, a folder's at a drive: nothing tells the two apart.
      `https://drive.example.com/folders/1${drawn(32, url, 79)}`,
    ]) {
      const text = `설정은 ${value} 입니다.`;
      expect(
        secretsIn(text, [{ name: "it", value }]).map(({ name }) => name),
        value,
      ).toEqual(["it"]);
      expect(
        secretsIn(text.replaceAll(/[A-Za-z0-9]/g, "x"), [{ name: "it", value }]),
        value,
      ).toEqual([]);
    }
  });

  it("is a password a program drew with any signs, whole, all but as many as the spec says", () => {
    const some = `${LETTERS_AND_DIGITS}!@#$%^&*`;
    const all = `${LETTERS_AND_DIGITS}!"#$%&'()*+,-./:;<=>?@[\\]^_\`{|}~`;
    for (const [alphabet, length, most] of [
      [some, 16, 14],
      [some, 20, 7],
      [some, 32, 1],
      [all, 16, 16],
      [all, 20, 10],
      [all, 32, 6],
      [all, 64, 6],
      [all, 80, 6],
    ] as const) {
      const values = Array.from({ length: 1_000 }, (_, at) => drawn(length, alphabet, 20_000 + at));
      const missed = values.filter((value) => {
        const said = `The password is\n${value}\nas asked.`;
        const found = (kept: string): boolean =>
          secretsIn(said, [{ name: "it", value: kept }]).length > 0;
        const alone = found(value);
        if (alone) {
          // As it stands in a file of settings and in JSON besides, and over two lines of a text.
          expect(found(`PORT=8080\nPASSWORD=${value}\nHOST=db\n`), value).toBe(true);
          expect(found(JSON.stringify({ user: "mira", password: value })), value).toBe(true);
          // A backslash ends a line of a shell, and is of no value there.
          const at = [9, 8, 7, 6].find((one) => !/[\\>]/.test(value.slice(one - 1, one + 1))) ?? 0;
          const file = `{\n  "password": ${JSON.stringify(value)}\n}\n`;
          expect(secretsIn(file, [{ name: "it", value }]), value).toHaveLength(1);
          const over = `> ${value.slice(0, at)}\n> ${value.slice(at)}`;
          expect(secretsIn(over, [{ name: "it", value }]), value).toHaveLength(1);
        }
        return !alone;
      });
      expect(missed.length / 10, `${length} of ${alphabet.length}`).toBeLessThanOrEqual(most);
    }
  });

  it("is found at every place of a text, the shortest that is looked for too", () => {
    const shortest = Array.from({ length: 40 }, (_, at) => drawn(12, LETTERS_AND_DIGITS, 600 + at))
      .filter((value) => tellingParts(value).length > 0)
      .slice(0, 10);
    expect(shortest).toHaveLength(10);
    for (const value of shortest) {
      for (let shift = 0; shift < 12; shift += 1) {
        expect(secretsIn(`${"·".repeat(shift)}${value}`, [{ name: "it", value }])).toHaveLength(1);
      }
    }
  });

  it("is of a long part what tells of it, and never the words it ends with", () => {
    const words = "-and-many-words-behind-it".repeat(4);
    const value = `${drawn(40, LETTERS_AND_DIGITS, 700)}${words}`;
    const store = [{ name: "it", value }];
    expect(secretsIn(`It is ${value}.`, store)).toHaveLength(1);
    expect(secretsIn(`It is ${words}.`, store)).toEqual([]);
    // Read whole it is a password, and no 64 characters of it are: a sign first, a digit last.
    expect(tellingParts(`so!${"long".repeat(20)}9`)).toEqual([]);
    const signed = `${words}${drawn(80, LETTERS_AND_DIGITS, 701)}`;
    expect(tellingParts(signed)).toEqual([signed.slice(-64)]);
  });

  it("is what tells of an address, of a file of settings and of a private key, and none of the rest", () => {
    const key = drawn(24, LETTERS_AND_DIGITS, 9);
    const other = drawn(32, HEX, 10);
    expect(tellingParts(`https://hooks.example.com/services/T0/B0/${key}`)).toEqual([key]);
    expect(tellingParts(`postgres://app:${key}@db.internal:5432/board`)).toEqual([key]);
    expect(tellingParts(`PORT=8080\nAPI_KEY="${key}"\nSALT=${other}\n`)).toEqual([key, other]);
    expect(tellingParts(JSON.stringify({ user: "mira", keys: [key], other }))).toEqual([
      key,
      other,
    ]);
    const { value, lines } = privateKey();
    expect(tellingParts(value)).toEqual(lines);
    expect(tellingParts(JSON.stringify({ private_key: value }))).toEqual(lines);
  });
});

/** The first line of a key and its last, put together here so that no scan of the repository reads a key. */
const BEGINS = `-----BEGIN ${"PRIVATE"} KEY-----`;
const ENDS = `-----END ${"PRIVATE"} KEY-----`;

/** An invented key of the shape a file has: its body drawn, a line of 64 characters each. */
function privateKey(kind = "PRIVATE KEY"): { readonly value: string; readonly lines: string[] } {
  const lines = [11, 12, 13].map((seed) => drawn(64, LETTERS_AND_DIGITS, seed));
  return {
    value: [`-----BEGIN ${kind}-----`, ...lines, `-----END ${kind}-----`].join("\n"),
    lines,
  };
}

describe("a value of the store in a text", () => {
  const value = drawn(28, LETTERS_AND_DIGITS, 20);
  const store = [
    { name: "host", value: "mail.example.com" },
    { name: "mail.password", value },
    { name: "other", value: drawn(28, LETTERS_AND_DIGITS, 21) },
  ];
  const found = [{ name: "mail.password", what: "your secret mail.password" }];

  it("is found however it is written: in a sentence, in quotes, in a block, over two lines", () => {
    const [before, after] = [value.slice(0, 11), value.slice(11)];
    for (const text of [
      value,
      `비밀번호는 ${value}입니다.`,
      `It is "${value}", as '${value}'.`,
      `\`${value}\``,
      `\`\`\`sh\nexport PASSWORD=${value}\n\`\`\``,
      `${before}\n${after}`,
      `${before}\r\n    ${after}`,
      `${before}\r${after}`,
      `> ${before}\n> ${after}`,
      `PASSWORD=${before}\\\n${after}`,
      JSON.stringify({ text: `${before}\n${after}` }),
      `${"x".repeat(999)}${value}${"y".repeat(999)}`,
    ]) {
      for (const shift of [0, 1, 2, 3, 4]) {
        expect(secretsIn(`${"·".repeat(shift)}${text}`, store), text).toEqual(found);
      }
    }
  });

  it("is not found in what is another value, a part of it, or a text without it", () => {
    for (const text of [
      "",
      "mail.example.com",
      "Take the password from your store: mail.password.",
      value.slice(1),
      value.slice(0, -1),
      value.split("").toReversed().join(""),
      `${value.slice(0, 11)} ${value.slice(11)}`,
    ]) {
      expect(secretsIn(text, store), text).toEqual([]);
    }
  });

  it("is said once, by its name alone, where its form says besides what it is", () => {
    for (const [name, token] of credentialsDrawn()) {
      expect(
        secretsIn(`${token} and ${token}`, [{ name: "git.token", value: token }]),
        name,
      ).toEqual([{ name: "git.token", what: "your secret git.token" }]);
    }
    const { value: key, lines } = privateKey("RSA PRIVATE KEY");
    const kept = [{ name: "deploy.key", value: key }];
    for (const text of [key, lines[1] ?? "", JSON.stringify({ key })]) {
      expect(secretsIn(text, kept), text).toEqual([
        { name: "deploy.key", what: "your secret deploy.key" },
      ]);
    }
  });
});

describe("what is taken out of a transcript", () => {
  const key = drawn(24, LETTERS_AND_DIGITS, 800);
  const settings = drawn(32, HEX, 801);
  const signs = ["aB3#", "kL9@", "mN2&", "pQ7"].join("");
  const store = [
    { name: "db.url", value: `postgres://app:${key}@db.internal:5432/board` },
    { name: "env", value: `PORT=8080\nAPI_KEY="${settings}"\nPASSWORD=${signs}\n` },
    { name: "deploy.key", value: privateKey().value },
    { name: "pin", value: key.slice(8, 13) },
    {
      name: "long",
      value: `${drawn(90, LETTERS_AND_DIGITS, 802)}.${drawn(90, LETTERS_AND_DIGITS, 803)}`,
    },
  ];
  const redact = redactorOf(store.map(({ value }) => value));

  it("is the part of a value that tells, as the console holds it back", () => {
    expect(redact(`login refused for app with ${key}`)).toBe(
      `login refused for app with ${WITHHELD}`,
    );
    expect(redact(`{"key":"${settings}","password":"${signs}"}`)).toBe(
      `{"key":"${WITHHELD}","password":"${WITHHELD}"}`,
    );
    expect(redact(`the key ${key.slice(0, 11)}\n  ${key.slice(11)} was refused`)).toBe(
      `the key ${WITHHELD} was refused`,
    );
    expect(redact(`app at db.internal:5432 with ${key.slice(0, 7)}\u2026`)).toBe(
      `app at db.internal:5432 with ${WITHHELD}\u2026`,
    );
    // The beginning of a part that is looked for by its last characters alone.
    const long = drawn(120, LETTERS_AND_DIGITS, 806);
    expect(redactorOf([`PORT=8080\nAPI_KEY=${long}\n`])(`curl -H ${long.slice(0, 40)}\u2026`)).toBe(
      `curl -H ${WITHHELD}\u2026`,
    );
  });

  it("is a value in two lines whole, where another value of the store stands in it", () => {
    const value = drawn(40, LETTERS_AND_DIGITS, 807);
    const lines = `it is ${value.slice(0, 20)}\n${value.slice(20)} there`;
    // One over the line's end, and a short one that would tear it.
    for (const within of [value.slice(5, 30), value.slice(24, 29)]) {
      expect(redactorOf([value, within])(lines), within).toBe(`it is ${WITHHELD} there`);
    }
  });

  it("is everything the console would hold the text back for, however it is written", () => {
    const next = drawnNumbers(804);
    const one = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)] as T;
    const pieces = [
      ...store.map(({ value }) => value),
      ...store.flatMap(({ value }) => [...tellingParts(value)]),
      ...credentialsDrawn().values(),
      `x${"ghs"}_${"a".repeat(4_090)}-${"ghs"}_${drawn(40, LETTERS_AND_DIGITS, 805)}`,
    ];
    const between = ["", "", " ", "\n", "\r\n> ", "\\n", "a", "-", '"', "=", "/", "\\\n"];
    let held = 0;
    for (let round = 0; round < 1_500; round += 1) {
      const text = Array.from({ length: 6 }, () => {
        const piece = one(pieces);
        const at = Math.floor(next() * piece.length);
        const cut = one([piece, piece, piece.slice(at), piece.slice(0, at)]);
        const into = Math.floor(next() * cut.length);
        return `${cut.slice(0, into)}${one(between)}${cut.slice(into)}${one(between)}`;
      }).join("");
      held += secretsIn(text, store).length > 0 ? 1 : 0;
      expect(secretsIn(redact(text), store), text).toEqual([]);
    }
    expect(held).toBeGreaterThan(1_000);
    // A short value goes last, and what stood behind it begins a word once it is gone.
    const glued = `word${credentialsDrawn().get("openai-key")}`;
    expect(redactorOf(["word"])(glued)).toBe(`${WITHHELD}${WITHHELD}`);
  }, 60_000);

  it("has an end where taking one out leaves another", () => {
    const value = ["a#B3", "$x%Y", "1&", WITHHELD].join("");
    expect(tellingParts(value)).toEqual([value]);
    const redactOne = redactorOf([value]);
    const ahead = value.slice(0, -WITHHELD.length);
    expect(redactOne(`it is ${ahead.repeat(3)}${value}.`)).toBe(`it is ${WITHHELD}.`);
    expect(redactOne(`it is ${ahead.repeat(5_000)}${value}.`)).toBe(WITHHELD);
  });
});

describe("what is a credential by its form alone", () => {
  it("is found with no store at all, and taken out of a transcript the same way", () => {
    const redact = redactorOf([]);
    for (const [name, token] of credentialsDrawn()) {
      for (const text of [
        token,
        `It is ${token}.`,
        `TOKEN="${token}"`,
        `https://x:${token}@git.example.com/acme/widgets.git`,
        `> ${token.slice(0, 20)}\n> ${token.slice(20)}`,
      ]) {
        expect(
          secretsIn(text).map((one) => one.name),
          `${name} in ${text}`,
        ).toEqual([name]);
      }
      expect(redact(`It is "${token}" there`), name).toBe(`It is "${WITHHELD}" there`);
      // Cut by a product inside it, its beginning says nothing: but for the one form that begins
      // with no word of its maker's, and with an id anybody may read.
      if (name !== "discord-token") {
        expect(redact(`It is ${token.slice(0, 30)}\u2026`), name).not.toContain(
          token.slice(12, 30),
        );
      }
    }
  });

  it("leaves nothing of itself where a terminal or a mail breaks it over lines, and the setting after it stays", () => {
    const url = `${LETTERS_AND_DIGITS}-_`;
    const ahead = "Monitoring1 up\n".repeat(12);
    for (const token of [
      `${"sk"}-proj-${drawn(156, url, 90)}`,
      `${"ghs"}_${drawn(300, LETTERS_AND_DIGITS, 91)}`,
      `${"glpat"}-${drawn(48, url, 92)}`,
      ...credentialsDrawn().values(),
    ]) {
      for (const redact of [redactorOf([]), redactorOf([token])]) {
        for (const columns of [120, 76, 30]) {
          for (const [end, quote] of [
            ["\n", ""],
            ["\r\n", "> "],
            ["\\n", "  "],
          ] as const) {
            const broken = (token.match(new RegExp(`.{1,${columns}}`, "g")) ?? []).join(
              `${end}${quote}`,
            );
            const shown = redact(`${ahead}the token is ${broken}${end}HOST=db.internal`);
            expect(shown, token.slice(0, 12)).toBe(
              `${ahead}the token is ${WITHHELD}${end}HOST=db.internal`,
            );
          }
        }
      }
      expect(redactorOf([])(`key: ${token}\nhost: db.internal`)).toBe(
        `key: ${WITHHELD}\nhost: db.internal`,
      );
    }
  });

  it("begins where a word does, whatever a tool wrote ahead of it for a line's end or a colour", () => {
    const redact = redactorOf([]);
    const uuid = "0197f3a2-6c1e-7b44-9d0f-3a5c8e21b7d6";
    for (const text of [
      `task-admin-dashboard-${uuid}`,
      `/home/mira/desk-admin-pages/desk-admin-round-two-${uuid}/notes.md`,
      `git checkout task-proj-${uuid}-run-2`,
      "kubectl logs linuxapp-7d9f8b6c5d-x2k4j-frontend-2b3c",
      "xapp-7d9f8b6c5d-x2k4j-frontend-2b3c-4d5e",
    ]) {
      expect(secretsIn(text), text).toEqual([]);
      expect(redact(text)).toBe(text);
      expect(redact(`${text}\u2026`)).toBe(`${text}\u2026`);
    }
    // Glued to a word it is held back from nobody, and taken out of a transcript, where that
    // costs nobody a turn: a sign-in of the console's above all, and where it was cut as well.
    for (const [name, token] of credentialsDrawn()) {
      expect(secretsIn(`token${token}`), name).toEqual([]);
      if (name !== "openai-key" && name !== "slack-token") {
        expect(redact(`token${token}`), name).toBe(`token${WITHHELD}`);
      }
    }
    const signIn = credentialsDrawn().get("console-token") ?? "";
    expect(redact(`token${signIn.slice(0, 30)}\u2026`)).toBe(`token${WITHHELD}\u2026`);
    const tokens = new Map([
      ...credentialsDrawn(),
      ["slack-token", `${"xapp"}-1-A0ACME-${drawn(40, HEX, 80)}`],
    ]);
    for (const [name, token] of [...credentialsDrawn(), ...tokens]) {
      for (const ahead of [
        "\u001b[32m",
        "\\u001b[1;32m",
        "\\n",
        "\\t",
        "%3D",
        "\\u003d",
        "_",
        "=",
      ]) {
        expect(
          secretsIn(`a word${ahead}${token}`).map((one) => one.name),
          `${ahead}${name}`,
        ).toEqual([name]);
        expect(redact(`a word${ahead}${token}`), `${ahead}${name}`).toBe(
          `a word${ahead}${WITHHELD}`,
        );
      }
      // At the beginning of a line, whole and broken over two, after a line that ends in a word.
      expect(
        secretsIn(`The token\n${token}\nas asked`).map((one) => one.name),
        name,
      ).toEqual([name]);
      expect(
        secretsIn(`The token\r\n> ${token.slice(0, 20)}\r\n> ${token.slice(20)}`).map(
          (one) => one.name,
        ),
        name,
      ).toEqual([name]);
    }
  });

  it("is a private key of any kind, in a file, in JSON, in one line and under a passphrase", () => {
    const redact = redactorOf([]);
    for (const kind of [
      "PRIVATE KEY",
      "RSA PRIVATE KEY",
      "OPENSSH PRIVATE KEY",
      "PGP PRIVATE KEY BLOCK",
    ]) {
      const { value, lines } = privateKey(kind);
      const locked = value.replace(
        "\n",
        "\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,00112233445566778899AABBCCDDEEFF\n\n",
      );
      for (const text of [value, locked, JSON.stringify({ value }), value.replaceAll("\n", " ")]) {
        expect(
          secretsIn(text).map(({ name }) => name),
          text,
        ).toEqual(["private-key"]);
        const shown = redact(`The key:\n${text}\nEnds.`);
        expect(shown).toContain(WITHHELD);
        for (const line of lines) {
          expect(shown).not.toContain(line.slice(0, 16));
        }
        expect(shown).toMatch(/^The key:\n.*\nEnds\.$/s);
      }
    }
  });

  it("is nothing that only speaks of one, and no id, digest, public key or placeholder", () => {
    const { value } = privateKey("PUBLIC KEY");
    for (const text of [
      ...PLAIN,
      "A GitHub token begins with ghp_ or github_pat_, a GitLab one with glpat-.",
      `ghp_${"x".repeat(36)}`,
      `github_pat_${"X".repeat(82)}`,
      `${"glpat"}-your-access-token-goes-here`,
      "xoxb-your-bot-token-goes-right-here",
      `${"xoxb"}-000000000000-0000000000000-${"x".repeat(24)}`,
      "sk-ant-api03-...",
      "sk-proj-<the key of your project>",
      "cns_t_... and cns_t_example",
      `cns_t_${"x".repeat(43)}`,
      "cns_t_not-a-token-the-console-knows-0000000000000000",
      `${BEGINS} is how the file begins, and ${ENDS} its end`,
      `${BEGINS}\n...\n${ENDS}`,
      value,
      `commit ${drawn(40, HEX, 30)}`,
      `sha256:${drawn(64, HEX, 31)}`,
      `sha512-${drawn(86, `${LETTERS_AND_DIGITS}+/`, 32)}==`,
      "0197f3a2-6c1e-7b44-9d0f-3a5c8e21b7d6",
      "https://console.example.com/projects/web/tasks/0197f3a2-6c1e-7b44-9d0f-3a5c8e21b7d6",
      `ssh-ed25519 ${drawn(68, LETTERS_AND_DIGITS, 33)} mira@desk`,
      // A web token of a page, three parts: no application's id begins it.
      `${drawn(24, LETTERS_AND_DIGITS, 34)}.${drawn(6, LETTERS_AND_DIGITS, 35)}.${drawn(38, LETTERS_AND_DIGITS, 36)}`,
      `M${drawn(23, LETTERS_AND_DIGITS, 37)}.${drawn(6, LETTERS_AND_DIGITS, 38)}.${drawn(38, LETTERS_AND_DIGITS, 39)}`,
      // The code of an invitation is what an administrator sends to whoever sets the machine up.
      "https://console.example.com/setup/QK7M-2XW9",
    ]) {
      expect(secretsIn(text), text).toEqual([]);
    }
  });
});

describe("what a look costs", () => {
  /** The shortest of a few, since the machine may be busy with something else. */
  const shortest = (work: () => void, times = 5): number =>
    Math.min(
      ...Array.from({ length: times }, () => {
        const from = performance.now();
        work();
        return performance.now() - from;
      }),
    );
  /** As many secrets as an account keeps, each as long as one may be: files of keys. */
  const full = Array.from({ length: 200 }, (_, index) => ({
    name: `secret-${index}`,
    value: Array.from({ length: 120 }, (_, line) =>
      drawn(64, LETTERS_AND_DIGITS, 1000 + index * 200 + line),
    ).join("\n"),
  }));

  it("is little for a comment, with a store as full as one may be, and for a file of ten megabytes", () => {
    const comment = "우리는 https://console.example.com/agents/mira 를 봅니다.\n".repeat(100);
    const usual = full.slice(0, 20).map(({ name, value }) => ({ name, value: value.slice(0, 64) }));
    expect(shortest(() => secretsIn(comment, usual))).toBeLessThan(20);
    expect(shortest(() => secretsIn(comment, full))).toBeLessThan(3_000);
    const line = `${drawn(70, LETTERS_AND_DIGITS, 50)} MNO -----BEGIN ghp_ ${drawn(9, HEX, 51)}\n`;
    const file = line.repeat(Math.ceil((10 * 1024 * 1024) / line.length));
    expect(shortest(() => secretsIn(file, usual))).toBeLessThan(3_000);
  }, 60_000);

  it("is little for a file of ten megabytes with a kept value on every line, a credential among them", () => {
    const token = credentialsDrawn().get("github-token") ?? "";
    const store = [
      { name: "session.key", value: drawn(40, LETTERS_AND_DIGITS, 52) },
      { name: "git.token", value: token },
    ];
    for (const line of [
      `2026-12-31T10:00:00Z info worker ${store[0]?.value} took a job in 12 ms, as it does every time\n`,
      `2026-12-31T10:00:00Z info worker ${token} took a job in 12 ms, as it does every time\n`,
      `${store[0]?.value} `,
    ]) {
      const file = line.repeat(Math.ceil((10 * 1024 * 1024) / line.length));
      let found: readonly { readonly name: string }[] = [];
      expect(
        shortest(() => {
          found = secretsIn(file, store);
        }),
        line,
      ).toBeLessThan(5_000);
      expect(found).toHaveLength(1);
    }
  }, 60_000);

  it("is little with a store made to be slow, of values that begin alike, for a file of what they share", () => {
    const shared = "aB3xY7".repeat(4);
    const file = shared.repeat(Math.ceil((10 * 1024 * 1024) / shared.length));
    const ends = [
      (at: number) => String(1_000_000 + at),
      (at: number) => drawn(16, LETTERS_AND_DIGITS, 5_000 + at),
    ];
    for (const end of ends) {
      const alike = Array.from({ length: 200 }, (_, index) => ({
        name: `secret-${index}`,
        value: Array.from({ length: 200 }, (_, at) => `${shared}${end(index * 200 + at)}`).join(
          "\n",
        ),
      }));
      expect(shortest(() => secretsIn(file, alike), 2)).toBeLessThan(8_000);
      if (end !== ends[0]) {
        // What each holds of its own is found still, however many begin as it does.
        const said = `It is ${shared}${end(137 * 200 + 199)}.`;
        expect(secretsIn(said, alike).map(({ name }) => name)).toEqual(["secret-137"]);
      }
    }
  }, 60_000);

  it("is bounded for one run of ten megabytes behind each beginning, which is held by what it begins with", () => {
    const most = 11 * 1024 * 1024;
    const run = drawn(65_536, LETTERS_AND_DIGITS, 53).repeat(most / 65_536);
    const digits = drawn(65_536, HEX, 54).repeat(most / 65_536);
    const long = (what: string): string => what.repeat(Math.ceil(most / what.length));
    for (const [text, name] of [
      [`${"cns"}_t_${run}`, "console-token"],
      [`${"ghp"}_${run}`, "github-token"],
      [`${"ghs"}_${run}`, "github-token"],
      [`${"github"}_pat_${run}`, "github-token"],
      [`${"glpat"}-${run}`, "gitlab-token"],
      [`${"xoxb"}-${run}`, "slack-token"],
      [`${"cfut"}_${run}`, "cloudflare-token"],
      [`${"dop"}_v1_${digits}`, "digitalocean-token"],
      [`${"sk"}-ant-api03-${run}`, "claude-key"],
      [`${"sk"}-proj-${run}`, "openai-key"],
      [`${BEGINS}${run}`, "private-key"],
      [`${BEGINS}\n${long(`${run.slice(0, 64)}\n`)}`, "private-key"],
      [`${BEGINS}\n${long(`${run.slice(0, 15)}\n`)}`, "private-key"],
      [`${BEGINS}\n${long("Name: some words\n")}`, "private-key"],
      [`${BEGINS}${long(" ")}`, undefined],
      [`${BEGINS}${long("> ")}`, undefined],
      [`\n${long(">")}`, undefined],
      [`\n${long("> ")}`, undefined],
      [`-----BEGIN ${long("A ")}`, undefined],
      [long("A1 "), undefined],
    ] as const) {
      const from = performance.now();
      const found = secretsIn(text).map((one) => one.name);
      expect(found, text.slice(0, 40)).toEqual(name === undefined ? [] : [name]);
      expect(performance.now() - from, text.slice(0, 40)).toBeLessThan(20_000);
    }
  }, 120_000);

  it("is no more for a text made to be slow", () => {
    for (const text of [
      BEGINS.repeat(20_000),
      `-----BEGIN ${"A ".repeat(200_000)}`,
      `${BEGINS}${"\\n".repeat(200_000)}`,
      `${BEGINS}${"a".repeat(500_000)}!`,
      "M".repeat(500_000),
      "\n".repeat(500_000),
      " \t".repeat(250_000),
      `${"> ".repeat(250_000)}\n`,
      "a.".repeat(250_000),
      "glpat-".repeat(100_000),
      "aglpat-".repeat(80_000),
      "a_glpat-".repeat(80_000),
      "a@b.".repeat(125_000),
      "=a.".repeat(160_000),
    ]) {
      expect(
        shortest(() => secretsIn(text, [{ name: "it", value: text.slice(0, 8_000) }])),
        text.slice(0, 40),
      ).toBeLessThan(1_000);
    }
  }, 60_000);
});
