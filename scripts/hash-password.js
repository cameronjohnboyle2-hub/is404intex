// The API setup utility uses Node.js password hashing to emit a salted credential record for configuration rather than storing plaintext.
const { randomBytes, scryptSync } = require("node:crypto");

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !process.stdin.isTTY) {
  console.error("Usage: node scripts/hash-password.js staff@example.org");
  process.exit(1);
}

process.stdout.write(`Enter a password for ${email}: `);
// Read keystrokes without terminal echo so the password is not displayed while the salted hash is prepared.
process.stdin.setRawMode(true);
process.stdin.resume();

let password = "";
// Handle cancellation, editing and Enter locally; output only the generated credential configuration after minimum-length validation.
process.stdin.on("data", (chunk) => {
  const character = chunk.toString();
  if (character === "\u0003") {
    process.stdout.write("\nCanceled.\n");
    process.exit(130);
  }
  if (character === "\r" || character === "\n") {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write("\n");
    if (password.length < 12) {
      console.error("Use a password with at least 12 characters.");
      process.exit(1);
    }
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64);
    process.stdout.write(`STAFF_PASSWORD_HASHES={"${email}":{"salt":"${salt.toString("hex")}","hash":"${hash.toString("hex")}"}}\n`);
    password = "";
    process.exit(0);
  }
  if (character === "\u007f" || character === "\b") {
    password = Array.from(password).slice(0, -1).join("");
    return;
  }
  if (!/[\u0000-\u001f\u007f]/.test(character)) password += character;
});
