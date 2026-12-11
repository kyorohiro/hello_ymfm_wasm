// SPDX-License-Identifier: BSD-3-Clause
async function setChannelAutoUpdate(page, enabled) {
  await page.locator('#dmgSettingTab').click();
  await page.locator('#dmgSettingAutoUpdate').setChecked(enabled);
  await page.locator('#dmgChipTab').click();
}
module.exports = {setChannelAutoUpdate};
