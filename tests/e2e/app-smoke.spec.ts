import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

test("starts the packaged Electron app and renders onboarding", async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), "financechat-e2e-"));
  const app = await electron.launch({
    args: ["."],
    env: {
      ...process.env,
      FINANCECHAT_USER_DATA_DIR: userDataDir
    }
  });

  try {
    const window = await app.firstWindow();
    await expect(window.getByText("把私密智能留在你的 Mac 上")).toBeVisible();
    await expect(window.getByText("开始使用")).toBeVisible();
  } finally {
    await app.close();
  }
});
