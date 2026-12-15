# A_I18N_KEYS_NEEDED — keys Account B must add to `en.json` and `my.json`

Account A never edits the catalogs. Burmese text is Unicode (never Zawgyi) and is a **draft for a native reader to review**.
Key naming: `<area>.<thing>.<state>`. `AppError.message` carries the key (C-011). Status after Phase 1: only keys for the five new error codes exist;
keys for feed tags, announcements, personal Drive UI states etc. are owned by B (`feed.tag.today`, `drive.personal.connect`, …) and are not listed here.

| Error code                 | Key                            | English                                                                 | Burmese                                                        |
| -------------------------- | ------------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| `DRIVE_NOT_CONNECTED`      | `drive.personal.not_connected` | Your Google Drive is not connected. Connect it to upload private files. | သင့် Google Drive ကို မချိတ်ဆက်ရသေးပါ။ Private ဖိုင်တင်ရန် အရင်ချိတ်ဆက်ပါ။     |
| `OWNER_DRIVE_UNAVAILABLE`  | `drive.platform.unavailable`   | The class Drive is not available right now. Please contact the Owner.   | Class Drive ကို ယခု အသုံးမပြုနိုင်ပါ။ Owner ကို ဆက်သွယ်ပါ။                   |
| `ATTACHMENT_NOT_ALLOWED`   | `attachments.not_allowed`      | This file cannot be attached here. Re-upload it as Public to share it.  | ဤဖိုင်ကို ဤနေရာတွင် ပူးတွဲ၍ မရပါ။ မျှဝေလိုပါက Public အဖြစ် ပြန်တင်ပါ။          |
| `NOTEPAD_VERSION_CONFLICT` | `notepad.version_conflict`     | The notepad was changed elsewhere. Choose which version to keep.        | Notepad ကို အခြားနေရာမှ ပြောင်းလဲထားပါသည်။ မည်သည့်ဗားရှင်းကို ထားမည်ကို ရွေးပါ။ |
| `NOTEPAD_TOO_LARGE`        | `notepad.too_large`            | The note is too long (maximum 20,000 characters).                       | စာသားအရှည်လွန်းပါသည် (အများဆုံး ၂၀,၀၀၀ လုံး)။                           |

Service message keys introduced by later phases (announcements, feed, upload-options, attachments) will be appended here when those services are written.
