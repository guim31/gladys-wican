# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration reads WiCAN adapters on the local network, over plain HTTP
(the only protocol of their web server), with three read-only GET requests; it
never writes to the adapter. The status page of the adapter
(`/check_status`) contains its Wi-Fi and MQTT passwords in clear: the
integration never reads, logs nor stores them. Under `/data` it keeps
`wican-adapters.json`: the id (MAC address), model, firmware, address, AutoPID
parameters and last values of each adapter seen. No secret is stored, no port
is opened, no cloud service is contacted.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
the WiCAN firmware (see
[meatpiHQ/wican-fw](https://github.com/meatpiHQ/wican-fw)), and the vehicles.
