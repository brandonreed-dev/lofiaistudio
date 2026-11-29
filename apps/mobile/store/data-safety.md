# Google Play Data Safety — working answers

These are the facts the Play Console questionnaire should reflect. Complete the form yourself;
Google's definitions can change and the console is the authority.

## Collection and sharing

- **Does the app collect or share any of the required user data types?** No. The developer does
  not receive or store app data. The app talks only to the Studio address the user configures.
- **Account creation:** the app signs in to the user's own Studio; the developer does not create
  or hold an account.
- **Advertising or marketing:** none.
- **Analytics:** none.
- **Crash reporting:** none.

If the console treats a request to a user-configured self-hosted server as "collection", state
that the data goes only to the user's own server and is not received by the developer; the
privacy policy explains this in plain language.

## Security

- **Encrypted in transit:** not always. A Studio on a trusted LAN may be plain HTTP, by design;
  HTTPS/WSS is supported and recommended for untrusted networks. Answer honestly and point to the
  policy.
- **Data deletion:** there is no developer-side data to delete. The app's **Disconnect/Unpair**
  actions clear the local Studio address and credential; Studio data is managed by the Studio
  operator.

## Permissions

- **Microphone:** requested at record time for voice input.
- **Internet/network:** required to reach the Studio.
- Uploads use the system picker; no broad storage permission.
- Downloads go to the app cache and the system share sheet.

## Content

The app itself has no feed, ads or social graph. It displays AI-generated and user-created content
from the user's Studio. Complete the content-rating questionnaire with that in mind.
