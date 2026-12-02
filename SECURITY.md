# Security

Please report security issues privately to the maintainers instead of filing a
public issue containing secrets, private artwork or exploitation details.

Use the official site's [feedback form](https://www.keyframe.it.com/feedback)
without attachments, or GitHub's private vulnerability reporting if it is enabled
for this repository. Describe the affected feature and how we can contact you.
Do not attach real provider keys, private share-management keys or private projects.
Feedback attachments are publicly accessible unlisted links and are not a secure
channel for vulnerability evidence.

We review reports on a best-effort basis. No response-time guarantee or bug-bounty
program is promised. Supported fixes target the current main branch.

For self-hosting, keep provider and Blob credentials out of Git. Browser variables
starting with `VITE_` are public. Do not place server secrets in them. Use your own
feedback destination and infrastructure, keep developer servers local, and review
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before installing licensed runtimes.

The release audit uses Gitleaks against all available Git refs and a tracked-file
snapshot, npm advisory checks for both lockfiles, and a dependency-license inventory.
A clean automated scan is not a guarantee that every vulnerability or secret has
been found. See [RELEASE-AUDIT.md](RELEASE-AUDIT.md) for scope and remaining gaps.
