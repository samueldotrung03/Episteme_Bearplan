# Gmail sign-in test: personal Gmail and Berkeley

December 22, 2026. This only answers one question: does each mailbox let BearPlans read one label? Morning email itself is not built.

## What the test can and cannot do

It asks for Google's read-only Gmail permission. That permission would allow reading mail, but the test can only ask for your address, your label names, and message IDs to count them. It shows label names, counts and the part of your address after the @. It saves nothing and cancels its own access at the end.

## Setup, once for each mailbox

Google's [Personal mode](https://support.google.com/cloud/answer/15549945) avoids sign-ins that expire after 7 days, but works only for the account that created it. So do this twice, once signed in to each account. Google's button names may differ slightly.

1. In Gmail, create a label called **BearPlans** and put a few course emails under it.
2. Signed in to the same account, open <https://console.cloud.google.com/auth/overview/personal> and follow Google's setup for a personal app called **BearPlans mail**. Choose Personal carefully: Google does not let that project switch later.
3. Open <https://console.cloud.google.com/apis/library/gmail.googleapis.com>, check that the same project is selected at the top, and choose **Enable**.
4. Open <https://console.cloud.google.com/auth/clients>. If setup did not already make one, choose **Create client**, then **Desktop app**, then **Create**. Download its JSON file.

Keep the downloaded file private. Do not paste it or its contents into a chat.

**If the Berkeley account stops you at any step, stop there and note the message.** That is a valid result.

## Run

In the project folder, with the real path of the downloaded file:

```bash
.venv/bin/python tools/gmail_spike.py personal "PATH-TO-PERSONAL-FILE.json"
```

```bash
.venv/bin/python tools/gmail_spike.py berkeley "PATH-TO-BERKELEY-FILE.json"
```

Pick the matching account in the browser and allow read-only Gmail access. Then type the label's number.

## Results

| Mailbox | Setup worked | Sign-in worked | Under the label | Last 7 days |
| --- | --- | --- | --- | --- |
| Personal | yes, December 23 | yes, indirectly (see below) | not counted | not counted |
| Berkeley | not in its own account; yes through the personal account's project (December 23) | **yes, reading is allowed** | not counted | not counted |

On December 23, after the Google Cloud terms were accepted in the Berkeley account, Google's automatic first project failed with: "You may not have permission to create projects in this organization. Contact your Google Workspace admin to verify you have the Project Creator role." No project, client or file was created. We did not retry or try the Personal setup page there. This blocks setup inside the Berkeley account; it does not show whether Berkeley mail can be read by a project owned by another account.

Later on December 23, with the user's OK, one project called BearPlans mail was created in the personal account instead: Gmail API on, External, Testing mode, both of the user's addresses as the only testers, one Desktop app client. Gmail reported a BearPlans label created in both mailboxes, but neither was there after a reload; a second try in Berkeley was also lost. Cause unknown. Testing mode sign-ins end after 7 days. The client secret was shown in the assistant's chat record during setup, so replace it before any lasting use.

The first run, meant for Berkeley, was signed in with a different account: the test read its address, saw it did not end in berkeley.edu and stopped. The only other approved tester is the personal address, so sign-in and reading work there too. The second run reported "Signed in to a berkeley.edu mailbox. Reading is allowed." and listed one existing label. It was then interrupted at the label question, so no `RESULT` line was printed and no messages were counted. Google confirmed cancelling access after both runs.

Still unknown: counting under a BearPlans label, how the weekly sign-in expiry behaves in practice, and whether Berkeley will keep allowing the app.
