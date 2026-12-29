# Go `net` 包文档

> **页面依据**：[pkg.go.dev/net@go1.27.1](https://pkg.go.dev/net@go1.27.1)　·　**内容源**：本机 `go doc -all net`（go1.27.1 windows/amd64）与源码示例
> 示例真源：`$(go env GOROOT)/src/net`　·　示例数：**23**（19 个数带 `Output` 会被 `go test` 实测）　·　导出日期：2026-10-02

> **阅读约定**：下文代码块均为 Go 源码 / `go doc` 输出的**声明原文** —— 常量是 `const (...)` 块、类型是 `type X struct {...}`、方法是 `func (r X) M(...)`，都按源码形式原样呈现（含其中的英文注释），不是排版错误，也不是漏译。说明文字已按段落重排（`go doc` 原本的 80 列硬换行已合并为自然段）。

## 目录

- [一、包概述](#一包概述)
- [二、API 索引](#二api-索引)
- [三、常量](#三常量)
- [四、包级变量](#四包级变量)
- [五、包级函数](#五包级函数)
- [六、类型](#六类型)
- [七、官方示例](#七官方示例)
- [附：BUG 说明](#附bug-说明)
- [附：源文件与子目录](#附源文件与子目录)

---

## 一、包概述

Package net provides a portable interface for network I/O, including TCP/IP, UDP, domain name resolution, and Unix domain sockets.

Although the package provides access to low-level networking primitives, most clients will need only the basic interface provided by the Dial, Listen, and Accept functions and the associated Conn and Listener interfaces. The crypto/tls package uses the same interfaces and similar Dial and Listen functions.

The Dial function connects to a server:

    conn, err := net.Dial("tcp", "golang.org:80")
    if err != nil {
    	// handle error
    }
    fmt.Fprintf(conn, "GET / HTTP/1.0\r\n\r\n")
    status, err := bufio.NewReader(conn).ReadString('\n')
    // ...

The Listen function creates servers:

    ln, err := net.Listen("tcp", ":8080")
    if err != nil {
    	// handle error
    }
    for {
    	conn, err := ln.Accept()
    	if err != nil {
    		// handle error
    	}
    	go handleConnection(conn)
    }

### Name Resolution

The method for resolving domain names, whether indirectly with functions like Dial or directly with functions like LookupHost and LookupAddr, varies by operating system.

On Unix systems, the resolver has two options for resolving names. It can use a pure Go resolver that sends DNS requests directly to the servers listed in /etc/resolv.conf, or it can use a cgo-based resolver that calls C library routines such as getaddrinfo and getnameinfo.

On Unix the pure Go resolver is preferred over the cgo resolver, because a blocked DNS request consumes only a goroutine, while a blocked C call consumes an operating system thread. When cgo is available, the cgo-based resolver is used instead under a variety of conditions: on systems that do not let programs make direct DNS requests (OS X), when the LOCALDOMAIN environment variable is present (even if empty), when the RES_OPTIONS or HOSTALIASES environment variable is non-empty, when the ASR_CONFIG environment variable is non-empty (OpenBSD only), when /etc/resolv.conf or /etc/nsswitch.conf specify the use of features that the Go resolver does not implement.

On all systems (except Plan 9), when the cgo resolver is being used this package applies a concurrent cgo lookup limit to prevent the system from running out of system threads. Currently, it is limited to 500 concurrent lookups.

The resolver decision can be overridden by setting the netdns value of the GODEBUG environment variable (see package runtime) to go or cgo, as in:

    export GODEBUG=netdns=go    # force pure Go resolver
    export GODEBUG=netdns=cgo   # force native resolver (cgo, win32)

The decision can also be forced while building the Go source tree by setting the netgo or netcgo build tag. The netgo build tag disables entirely the use of the native (CGO) resolver, meaning the Go resolver is the only one that can be used. With the netcgo build tag the native and the pure Go resolver are compiled into the binary, but the native (CGO) resolver is preferred over the Go resolver. With netcgo, the Go resolver can still be forced at runtime with GODEBUG=netdns=go.

A numeric netdns setting, as in GODEBUG=netdns=1, causes the resolver to print debugging information about its decisions. To force a particular resolver while also printing debugging information, join the two settings by a plus sign, as in GODEBUG=netdns=go+1.

The Go resolver will send an EDNS0 additional header with a DNS request, to signal a willingness to accept a larger DNS packet size. This can reportedly cause sporadic failures with the DNS server run by some modems and routers. Setting GODEBUG=netedns0=0 will disable sending the additional header.

On macOS, if Go code that uses the net package is built with -buildmode=c-archive, linking the resulting archive into a C program requires passing -lresolv when linking the C code.

On Plan 9, the resolver always accesses /net/cs and /net/dns.

On Windows, in Go 1.18.x and earlier, the resolver always used C library functions, such as GetAddrInfo and DnsQuery.

---

## 二、API 索引

### 常量

- `IPv4len`、`IPv6len`

### 变量

- `IPv4bcast`、`IPv4allsys`、`IPv4allrouter`、`IPv4zero`
- `IPv6zero`、`IPv6unspecified`、`IPv6loopback`、`IPv6interfacelocalallnodes`、`IPv6linklocalallnodes`、`IPv6linklocalallrouters`
- `ErrWriteToConnected`
- `DefaultResolver`
- `ErrClosed`

### 函数

- [`Dial`](#dial)
- [`DialIP`](#dialip)
- [`DialTCP`](#dialtcp)
- [`DialTimeout`](#dialtimeout)
- [`DialUDP`](#dialudp)
- [`DialUnix`](#dialunix)
- [`FileConn`](#fileconn)
- [`FileListener`](#filelistener)
- [`FilePacketConn`](#filepacketconn)
- [`InterfaceAddrs`](#interfaceaddrs)
- [`InterfaceByIndex`](#interfacebyindex)
- [`InterfaceByName`](#interfacebyname)
- [`Interfaces`](#interfaces)
- [`JoinHostPort`](#joinhostport)
- [`Listen`](#listen)
- [`ListenIP`](#listenip)
- [`ListenMulticastUDP`](#listenmulticastudp)
- [`ListenPacket`](#listenpacket)
- [`ListenTCP`](#listentcp)
- [`ListenUDP`](#listenudp)
- [`ListenUnix`](#listenunix)
- [`ListenUnixgram`](#listenunixgram)
- [`LookupAddr`](#lookupaddr)
- [`LookupCNAME`](#lookupcname)
- [`LookupHost`](#lookuphost)
- [`LookupIP`](#lookupip)
- [`LookupMX`](#lookupmx)
- [`LookupNS`](#lookupns)
- [`LookupPort`](#lookupport)
- [`LookupSRV`](#lookupsrv)
- [`LookupTXT`](#lookuptxt)
- [`ParseCIDR`](#parsecidr)
- [`ParseMAC`](#parsemac)
- [`Pipe`](#pipe)
- [`ResolveIPAddr`](#resolveipaddr)
- [`ResolveTCPAddr`](#resolvetcpaddr)
- [`ResolveUDPAddr`](#resolveudpaddr)
- [`ResolveUnixAddr`](#resolveunixaddr)
- [`SplitHostPort`](#splithostport)

### 类型

- [`Addr`](#type-addr)
- [`AddrError`](#type-addrerror)
  - [`AddrError.Error`](#addrerror-error)
  - [`AddrError.Temporary`](#addrerror-temporary)
  - [`AddrError.Timeout`](#addrerror-timeout)
- [`Buffers`](#type-buffers)
  - [`Buffers.Read`](#buffers-read)
  - [`Buffers.WriteTo`](#buffers-writeto)
- [`Conn`](#type-conn)
- [`DNSConfigError`](#type-dnsconfigerror)
  - [`DNSConfigError.Error`](#dnsconfigerror-error)
  - [`DNSConfigError.Temporary`](#dnsconfigerror-temporary)
  - [`DNSConfigError.Timeout`](#dnsconfigerror-timeout)
  - [`DNSConfigError.Unwrap`](#dnsconfigerror-unwrap)
- [`DNSError`](#type-dnserror)
  - [`DNSError.Error`](#dnserror-error)
  - [`DNSError.Temporary`](#dnserror-temporary)
  - [`DNSError.Timeout`](#dnserror-timeout)
  - [`DNSError.Unwrap`](#dnserror-unwrap)
- [`Dialer`](#type-dialer)
  - [`Dialer.Dial`](#dialer-dial)
  - [`Dialer.DialContext`](#dialer-dialcontext)
  - [`Dialer.DialIP`](#dialer-dialip)
  - [`Dialer.DialTCP`](#dialer-dialtcp)
  - [`Dialer.DialUDP`](#dialer-dialudp)
  - [`Dialer.DialUnix`](#dialer-dialunix)
  - [`Dialer.MultipathTCP`](#dialer-multipathtcp)
  - [`Dialer.SetMultipathTCP`](#dialer-setmultipathtcp)
- [`Error`](#type-error)
- [`Flags`](#type-flags)
  - 相关常量：`FlagUp`、`FlagBroadcast`、`FlagLoopback`、`FlagPointToPoint`、`FlagMulticast`、`FlagRunning`
  - [`Flags.String`](#flags-string)
- [`HardwareAddr`](#type-hardwareaddr)
  - [`HardwareAddr.String`](#hardwareaddr-string)
- [`IP`](#type-ip)
  - [`IPv4`](#ipv4)　*（构造 / 返回 `IP` 的包级函数）*
  - [`ParseIP`](#parseip)　*（构造 / 返回 `IP` 的包级函数）*
  - [`IP.AppendText`](#ip-appendtext)
  - [`IP.DefaultMask`](#ip-defaultmask)
  - [`IP.Equal`](#ip-equal)
  - [`IP.IsGlobalUnicast`](#ip-isglobalunicast)
  - [`IP.IsInterfaceLocalMulticast`](#ip-isinterfacelocalmulticast)
  - [`IP.IsLinkLocalMulticast`](#ip-islinklocalmulticast)
  - [`IP.IsLinkLocalUnicast`](#ip-islinklocalunicast)
  - [`IP.IsLoopback`](#ip-isloopback)
  - [`IP.IsMulticast`](#ip-ismulticast)
  - [`IP.IsPrivate`](#ip-isprivate)
  - [`IP.IsUnspecified`](#ip-isunspecified)
  - [`IP.MarshalText`](#ip-marshaltext)
  - [`IP.Mask`](#ip-mask)
  - [`IP.String`](#ip-string)
  - [`IP.To16`](#ip-to16)
  - [`IP.To4`](#ip-to4)
  - [`IP.UnmarshalText`](#ip-unmarshaltext)
- [`IPAddr`](#type-ipaddr)
  - [`IPAddr.Network`](#ipaddr-network)
  - [`IPAddr.String`](#ipaddr-string)
- [`IPConn`](#type-ipconn)
  - [`IPConn.Close`](#ipconn-close)
  - [`IPConn.File`](#ipconn-file)
  - [`IPConn.LocalAddr`](#ipconn-localaddr)
  - [`IPConn.Read`](#ipconn-read)
  - [`IPConn.ReadFrom`](#ipconn-readfrom)
  - [`IPConn.ReadFromIP`](#ipconn-readfromip)
  - [`IPConn.ReadMsgIP`](#ipconn-readmsgip)
  - [`IPConn.RemoteAddr`](#ipconn-remoteaddr)
  - [`IPConn.SetDeadline`](#ipconn-setdeadline)
  - [`IPConn.SetReadBuffer`](#ipconn-setreadbuffer)
  - [`IPConn.SetReadDeadline`](#ipconn-setreaddeadline)
  - [`IPConn.SetWriteBuffer`](#ipconn-setwritebuffer)
  - [`IPConn.SetWriteDeadline`](#ipconn-setwritedeadline)
  - [`IPConn.SyscallConn`](#ipconn-syscallconn)
  - [`IPConn.Write`](#ipconn-write)
  - [`IPConn.WriteMsgIP`](#ipconn-writemsgip)
  - [`IPConn.WriteTo`](#ipconn-writeto)
  - [`IPConn.WriteToIP`](#ipconn-writetoip)
- [`IPMask`](#type-ipmask)
  - [`CIDRMask`](#cidrmask)　*（构造 / 返回 `IPMask` 的包级函数）*
  - [`IPv4Mask`](#ipv4mask)　*（构造 / 返回 `IPMask` 的包级函数）*
  - [`IPMask.Size`](#ipmask-size)
  - [`IPMask.String`](#ipmask-string)
- [`IPNet`](#type-ipnet)
  - [`IPNet.Contains`](#ipnet-contains)
  - [`IPNet.Network`](#ipnet-network)
  - [`IPNet.String`](#ipnet-string)
- [`Interface`](#type-interface)
  - [`Interface.Addrs`](#interface-addrs)
  - [`Interface.MulticastAddrs`](#interface-multicastaddrs)
- [`InvalidAddrError`](#type-invalidaddrerror)
  - [`InvalidAddrError.Error`](#invalidaddrerror-error)
  - [`InvalidAddrError.Temporary`](#invalidaddrerror-temporary)
  - [`InvalidAddrError.Timeout`](#invalidaddrerror-timeout)
- [`KeepAliveConfig`](#type-keepaliveconfig)
- [`ListenConfig`](#type-listenconfig)
  - [`ListenConfig.Listen`](#listenconfig-listen)
  - [`ListenConfig.ListenPacket`](#listenconfig-listenpacket)
  - [`ListenConfig.MultipathTCP`](#listenconfig-multipathtcp)
  - [`ListenConfig.SetMultipathTCP`](#listenconfig-setmultipathtcp)
- [`Listener`](#type-listener)
- [`MX`](#type-mx)
- [`NS`](#type-ns)
- [`OpError`](#type-operror)
  - [`OpError.Error`](#operror-error)
  - [`OpError.Temporary`](#operror-temporary)
  - [`OpError.Timeout`](#operror-timeout)
  - [`OpError.Unwrap`](#operror-unwrap)
- [`PacketConn`](#type-packetconn)
- [`ParseError`](#type-parseerror)
  - [`ParseError.Error`](#parseerror-error)
  - [`ParseError.Temporary`](#parseerror-temporary)
  - [`ParseError.Timeout`](#parseerror-timeout)
- [`Resolver`](#type-resolver)
  - [`Resolver.LookupAddr`](#resolver-lookupaddr)
  - [`Resolver.LookupCNAME`](#resolver-lookupcname)
  - [`Resolver.LookupHost`](#resolver-lookuphost)
  - [`Resolver.LookupIP`](#resolver-lookupip)
  - [`Resolver.LookupIPAddr`](#resolver-lookupipaddr)
  - [`Resolver.LookupMX`](#resolver-lookupmx)
  - [`Resolver.LookupNS`](#resolver-lookupns)
  - [`Resolver.LookupNetIP`](#resolver-lookupnetip)
  - [`Resolver.LookupPort`](#resolver-lookupport)
  - [`Resolver.LookupSRV`](#resolver-lookupsrv)
  - [`Resolver.LookupTXT`](#resolver-lookuptxt)
- [`SRV`](#type-srv)
- [`TCPAddr`](#type-tcpaddr)
  - [`TCPAddrFromAddrPort`](#tcpaddrfromaddrport)　*（构造 / 返回 `TCPAddr` 的包级函数）*
  - [`TCPAddr.AddrPort`](#tcpaddr-addrport)
  - [`TCPAddr.Network`](#tcpaddr-network)
  - [`TCPAddr.String`](#tcpaddr-string)
- [`TCPConn`](#type-tcpconn)
  - [`TCPConn.Close`](#tcpconn-close)
  - [`TCPConn.CloseRead`](#tcpconn-closeread)
  - [`TCPConn.CloseWrite`](#tcpconn-closewrite)
  - [`TCPConn.File`](#tcpconn-file)
  - [`TCPConn.LocalAddr`](#tcpconn-localaddr)
  - [`TCPConn.MultipathTCP`](#tcpconn-multipathtcp)
  - [`TCPConn.Read`](#tcpconn-read)
  - [`TCPConn.ReadFrom`](#tcpconn-readfrom)
  - [`TCPConn.RemoteAddr`](#tcpconn-remoteaddr)
  - [`TCPConn.SetDeadline`](#tcpconn-setdeadline)
  - [`TCPConn.SetKeepAlive`](#tcpconn-setkeepalive)
  - [`TCPConn.SetKeepAliveConfig`](#tcpconn-setkeepaliveconfig)
  - [`TCPConn.SetKeepAlivePeriod`](#tcpconn-setkeepaliveperiod)
  - [`TCPConn.SetLinger`](#tcpconn-setlinger)
  - [`TCPConn.SetNoDelay`](#tcpconn-setnodelay)
  - [`TCPConn.SetReadBuffer`](#tcpconn-setreadbuffer)
  - [`TCPConn.SetReadDeadline`](#tcpconn-setreaddeadline)
  - [`TCPConn.SetWriteBuffer`](#tcpconn-setwritebuffer)
  - [`TCPConn.SetWriteDeadline`](#tcpconn-setwritedeadline)
  - [`TCPConn.SyscallConn`](#tcpconn-syscallconn)
  - [`TCPConn.Write`](#tcpconn-write)
  - [`TCPConn.WriteTo`](#tcpconn-writeto)
- [`TCPListener`](#type-tcplistener)
  - [`TCPListener.Accept`](#tcplistener-accept)
  - [`TCPListener.AcceptTCP`](#tcplistener-accepttcp)
  - [`TCPListener.Addr`](#tcplistener-addr)
  - [`TCPListener.Close`](#tcplistener-close)
  - [`TCPListener.File`](#tcplistener-file)
  - [`TCPListener.SetDeadline`](#tcplistener-setdeadline)
  - [`TCPListener.SyscallConn`](#tcplistener-syscallconn)
- [`UDPAddr`](#type-udpaddr)
  - [`UDPAddrFromAddrPort`](#udpaddrfromaddrport)　*（构造 / 返回 `UDPAddr` 的包级函数）*
  - [`UDPAddr.AddrPort`](#udpaddr-addrport)
  - [`UDPAddr.Network`](#udpaddr-network)
  - [`UDPAddr.String`](#udpaddr-string)
- [`UDPConn`](#type-udpconn)
  - [`UDPConn.Close`](#udpconn-close)
  - [`UDPConn.File`](#udpconn-file)
  - [`UDPConn.LocalAddr`](#udpconn-localaddr)
  - [`UDPConn.Read`](#udpconn-read)
  - [`UDPConn.ReadFrom`](#udpconn-readfrom)
  - [`UDPConn.ReadFromUDP`](#udpconn-readfromudp)
  - [`UDPConn.ReadFromUDPAddrPort`](#udpconn-readfromudpaddrport)
  - [`UDPConn.ReadMsgUDP`](#udpconn-readmsgudp)
  - [`UDPConn.ReadMsgUDPAddrPort`](#udpconn-readmsgudpaddrport)
  - [`UDPConn.RemoteAddr`](#udpconn-remoteaddr)
  - [`UDPConn.SetDeadline`](#udpconn-setdeadline)
  - [`UDPConn.SetReadBuffer`](#udpconn-setreadbuffer)
  - [`UDPConn.SetReadDeadline`](#udpconn-setreaddeadline)
  - [`UDPConn.SetWriteBuffer`](#udpconn-setwritebuffer)
  - [`UDPConn.SetWriteDeadline`](#udpconn-setwritedeadline)
  - [`UDPConn.SyscallConn`](#udpconn-syscallconn)
  - [`UDPConn.Write`](#udpconn-write)
  - [`UDPConn.WriteMsgUDP`](#udpconn-writemsgudp)
  - [`UDPConn.WriteMsgUDPAddrPort`](#udpconn-writemsgudpaddrport)
  - [`UDPConn.WriteTo`](#udpconn-writeto)
  - [`UDPConn.WriteToUDP`](#udpconn-writetoudp)
  - [`UDPConn.WriteToUDPAddrPort`](#udpconn-writetoudpaddrport)
- [`UnixAddr`](#type-unixaddr)
  - [`UnixAddr.Network`](#unixaddr-network)
  - [`UnixAddr.String`](#unixaddr-string)
- [`UnixConn`](#type-unixconn)
  - [`UnixConn.Close`](#unixconn-close)
  - [`UnixConn.CloseRead`](#unixconn-closeread)
  - [`UnixConn.CloseWrite`](#unixconn-closewrite)
  - [`UnixConn.File`](#unixconn-file)
  - [`UnixConn.LocalAddr`](#unixconn-localaddr)
  - [`UnixConn.Read`](#unixconn-read)
  - [`UnixConn.ReadFrom`](#unixconn-readfrom)
  - [`UnixConn.ReadFromUnix`](#unixconn-readfromunix)
  - [`UnixConn.ReadMsgUnix`](#unixconn-readmsgunix)
  - [`UnixConn.RemoteAddr`](#unixconn-remoteaddr)
  - [`UnixConn.SetDeadline`](#unixconn-setdeadline)
  - [`UnixConn.SetReadBuffer`](#unixconn-setreadbuffer)
  - [`UnixConn.SetReadDeadline`](#unixconn-setreaddeadline)
  - [`UnixConn.SetWriteBuffer`](#unixconn-setwritebuffer)
  - [`UnixConn.SetWriteDeadline`](#unixconn-setwritedeadline)
  - [`UnixConn.SyscallConn`](#unixconn-syscallconn)
  - [`UnixConn.Write`](#unixconn-write)
  - [`UnixConn.WriteMsgUnix`](#unixconn-writemsgunix)
  - [`UnixConn.WriteTo`](#unixconn-writeto)
  - [`UnixConn.WriteToUnix`](#unixconn-writetounix)
- [`UnixListener`](#type-unixlistener)
  - [`UnixListener.Accept`](#unixlistener-accept)
  - [`UnixListener.AcceptUnix`](#unixlistener-acceptunix)
  - [`UnixListener.Addr`](#unixlistener-addr)
  - [`UnixListener.Close`](#unixlistener-close)
  - [`UnixListener.File`](#unixlistener-file)
  - [`UnixListener.SetDeadline`](#unixlistener-setdeadline)
  - [`UnixListener.SetUnlinkOnClose`](#unixlistener-setunlinkonclose)
  - [`UnixListener.SyscallConn`](#unixlistener-syscallconn)
- [`UnknownNetworkError`](#type-unknownnetworkerror)
  - [`UnknownNetworkError.Error`](#unknownnetworkerror-error)
  - [`UnknownNetworkError.Temporary`](#unknownnetworkerror-temporary)
  - [`UnknownNetworkError.Timeout`](#unknownnetworkerror-timeout)

---

## 三、常量

```go
const (
	IPv4len = 4
	IPv6len = 16
)
```

IP address lengths (bytes).

---

## 四、包级变量

### `var (`

```go
var (
	IPv4bcast     = IPv4(255, 255, 255, 255) // limited broadcast
	IPv4allsys    = IPv4(224, 0, 0, 1)       // all systems
	IPv4allrouter = IPv4(224, 0, 0, 2)       // all routers
	IPv4zero      = IPv4(0, 0, 0, 0)         // all zeros
)
```

Well-known IPv4 addresses

### `var (`

```go
var (
	IPv6zero                   = IP{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}
	IPv6unspecified            = IP{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}
	IPv6loopback               = IP{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}
	IPv6interfacelocalallnodes = IP{0xff, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x01}
	IPv6linklocalallnodes      = IP{0xff, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x01}
	IPv6linklocalallrouters    = IP{0xff, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x02}
)
```

Well-known IPv6 addresses

### `var (`

```go
var (
	ErrWriteToConnected = errors.New("use of WriteTo with pre-connected connection")
)
```

Various errors contained in OpError.

### `DefaultResolver`

```go
var DefaultResolver = &Resolver{}
```

DefaultResolver is the resolver used by the package-level Lookup functions and by Dialers without a specified Resolver.

### `ErrClosed`

```go
var ErrClosed error = errClosed
```

ErrClosed is the error returned by an I/O call on a network connection that has already been closed, or that is closed by another goroutine before the I/O is completed. This may be wrapped in another error, and should normally be tested using errors.Is(err, net.ErrClosed).

---

## 五、包级函数

### `Dial`

```go
func Dial(network, address string) (Conn, error)
```

Dial connects to the address on the named network.

Known networks are "tcp", "tcp4" (IPv4-only), "tcp6" (IPv6-only), "udp", "udp4" (IPv4-only), "udp6" (IPv6-only), "ip", "ip4" (IPv4-only), "ip6" (IPv6-only), "unix", "unixgram" and "unixpacket".

For TCP and UDP networks, the address has the form "host:port". The host must be a literal IP address, or a host name that can be resolved to IP addresses. The port must be a literal port number or a service name. If the host is a literal IPv6 address it must be enclosed in square brackets, as in "[2001:db8::1]:80" or "[fe80::1%zone]:80". The zone specifies the scope of the literal IPv6 address as defined in RFC 4007. The functions JoinHostPort and SplitHostPort manipulate a pair of host and port in this form. When using TCP, and the host resolves to multiple IP addresses, Dial will try each IP address in order until one succeeds.

Examples:

    Dial("tcp", "golang.org:http")
    Dial("tcp", "192.0.2.1:http")
    Dial("tcp", "198.51.100.1:80")
    Dial("udp", "[2001:db8::1]:domain")
    Dial("udp", "[fe80::1%lo0]:53")
    Dial("tcp", ":80")

For IP networks, the network must be "ip", "ip4" or "ip6" followed by a colon and a literal protocol number or a protocol name, and the address has the form "host". The host must be a literal IP address or a literal IPv6 address with zone. It depends on each operating system how the operating system behaves with a non-well known protocol number such as "0" or "255".

Examples:

    Dial("ip4:1", "192.0.2.1")
    Dial("ip6:ipv6-icmp", "2001:db8::1")
    Dial("ip6:58", "fe80::1%lo0")

For TCP, UDP and IP networks, if the host is empty or a literal unspecified IP address, as in ":80", "0.0.0.0:80" or "[::]:80" for TCP and UDP, "", "0.0.0.0" or "::" for IP, the local system is assumed.

For Unix networks, the address must be a file system path.

### `DialIP`

```go
func DialIP(network string, laddr, raddr *IPAddr) (*IPConn, error)
```

DialIP acts like Dial for IP networks.

The network must be an IP network name; see func Dial for details.

If laddr is nil, a local address is automatically chosen. If the IP field of raddr is nil or an unspecified IP address, the local system is assumed.

### `DialTCP`

```go
func DialTCP(network string, laddr, raddr *TCPAddr) (*TCPConn, error)
```

DialTCP acts like Dial for TCP networks.

The network must be a TCP network name; see func Dial for details.

If laddr is nil, a local address is automatically chosen. If the IP field of raddr is nil or an unspecified IP address, the local system is assumed.

### `DialTimeout`

```go
func DialTimeout(network, address string, timeout time.Duration) (Conn, error)
```

DialTimeout acts like Dial but takes a timeout.

The timeout includes name resolution, if required. When using TCP, and the host in the address parameter resolves to multiple IP addresses, the timeout is spread over each consecutive dial, such that each is given an appropriate fraction of the time to connect.

See func Dial for a description of the network and address parameters.

### `DialUDP`

```go
func DialUDP(network string, laddr, raddr *UDPAddr) (*UDPConn, error)
```

DialUDP acts like Dial for UDP networks.

The network must be a UDP network name; see func Dial for details.

If laddr is nil, a local address is automatically chosen. If the IP field of raddr is nil or an unspecified IP address, the local system is assumed.

### `DialUnix`

```go
func DialUnix(network string, laddr, raddr *UnixAddr) (*UnixConn, error)
```

DialUnix acts like Dial for Unix networks.

The network must be a Unix network name; see func Dial for details.

If laddr is non-nil, it is used as the local address for the connection.

### `FileConn`

```go
func FileConn(f *os.File) (c Conn, err error)
```

FileConn returns a copy of the network connection corresponding to the open file f. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

### `FileListener`

```go
func FileListener(f *os.File) (ln Listener, err error)
```

FileListener returns a copy of the network listener corresponding to the open file f. It is the caller's responsibility to close ln when finished. Closing ln does not affect f, and closing f does not affect ln.

### `FilePacketConn`

```go
func FilePacketConn(f *os.File) (c PacketConn, err error)
```

FilePacketConn returns a copy of the packet network connection corresponding to the open file f. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

### `InterfaceAddrs`

```go
func InterfaceAddrs() ([]Addr, error)
```

InterfaceAddrs returns a list of the system's unicast interface addresses.

The returned list does not identify the associated interface; use Interfaces and Interface.Addrs for more detail.

### `InterfaceByIndex`

```go
func InterfaceByIndex(index int) (*Interface, error)
```

InterfaceByIndex returns the interface specified by index.

On Solaris, it returns one of the logical network interfaces sharing the logical data link; for more precision use InterfaceByName.

### `InterfaceByName`

```go
func InterfaceByName(name string) (*Interface, error)
```

InterfaceByName returns the interface specified by name.

### `Interfaces`

```go
func Interfaces() ([]Interface, error)
```

Interfaces returns a list of the system's network interfaces.

### `JoinHostPort`

```go
func JoinHostPort(host, port string) string
```

JoinHostPort combines host and port into a network address of the form "host:port". If host contains a colon, as found in literal IPv6 addresses, then JoinHostPort returns "[host]:port".

See func Dial for a description of the host and port parameters.

### `Listen`

```go
func Listen(network, address string) (Listener, error)
```

Listen announces on the local network address.

The network must be "tcp", "tcp4", "tcp6", "unix" or "unixpacket".

For TCP networks, if the host in the address parameter is empty or a literal unspecified IP address, Listen listens on all available unicast and anycast IP addresses of the local system. To only use IPv4, use network "tcp4". The address can use a host name, but this is not recommended, because it will create a listener for at most one of the host's IP addresses. If the port in the address parameter is empty or "0", as in "127.0.0.1:" or "[::1]:0", a port number is automatically chosen. The Addr method of Listener can be used to discover the chosen port.

See func Dial for a description of the network and address parameters.

Listen uses context.Background internally; to specify the context, use ListenConfig.Listen.

### `ListenIP`

```go
func ListenIP(network string, laddr *IPAddr) (*IPConn, error)
```

ListenIP acts like ListenPacket for IP networks.

The network must be an IP network name; see func Dial for details.

If the IP field of laddr is nil or an unspecified IP address, ListenIP listens on all available IP addresses of the local system except multicast IP addresses.

### `ListenMulticastUDP`

```go
func ListenMulticastUDP(network string, ifi *Interface, gaddr *UDPAddr) (*UDPConn, error)
```

ListenMulticastUDP acts like ListenPacket for UDP networks but takes a group address on a specific network interface.

The network must be a UDP network name; see func Dial for details.

ListenMulticastUDP listens on all available IP addresses of the local system including the group, multicast IP address. If ifi is nil, ListenMulticastUDP uses the system-assigned multicast interface, although this is not recommended because the assignment depends on platforms and sometimes it might require routing configuration. If the Port field of gaddr is 0, a port number is automatically chosen.

ListenMulticastUDP is just for convenience of simple, small applications. There are golang.org/x/net/ipv4 and golang.org/x/net/ipv6 packages for general purpose uses.

Note that ListenMulticastUDP will set the IP_MULTICAST_LOOP socket option to 0 under IPPROTO_IP, to disable loopback of multicast packets.

### `ListenPacket`

```go
func ListenPacket(network, address string) (PacketConn, error)
```

ListenPacket announces on the local network address.

The network must be "udp", "udp4", "udp6", "unixgram", or an IP transport. The IP transports are "ip", "ip4", or "ip6" followed by a colon and a literal protocol number or a protocol name, as in "ip:1" or "ip:icmp".

For UDP and IP networks, if the host in the address parameter is empty or a literal unspecified IP address, ListenPacket listens on all available IP addresses of the local system except multicast IP addresses. To only use IPv4, use network "udp4" or "ip4:proto". The address can use a host name, but this is not recommended, because it will create a listener for at most one of the host's IP addresses. If the port in the address parameter is empty or "0", as in "127.0.0.1:" or "[::1]:0", a port number is automatically chosen. The LocalAddr method of PacketConn can be used to discover the chosen port.

See func Dial for a description of the network and address parameters.

ListenPacket uses context.Background internally; to specify the context, use ListenConfig.ListenPacket.

### `ListenTCP`

```go
func ListenTCP(network string, laddr *TCPAddr) (*TCPListener, error)
```

ListenTCP acts like Listen for TCP networks.

The network must be a TCP network name; see func Dial for details.

If the IP field of laddr is nil or an unspecified IP address, ListenTCP listens on all available unicast and anycast IP addresses of the local system. If the Port field of laddr is 0, a port number is automatically chosen.

### `ListenUDP`

```go
func ListenUDP(network string, laddr *UDPAddr) (*UDPConn, error)
```

ListenUDP acts like ListenPacket for UDP networks.

The network must be a UDP network name; see func Dial for details.

If the IP field of laddr is nil or an unspecified IP address, ListenUDP listens on all available IP addresses of the local system except multicast IP addresses. If the Port field of laddr is 0, a port number is automatically chosen.

### `ListenUnix`

```go
func ListenUnix(network string, laddr *UnixAddr) (*UnixListener, error)
```

ListenUnix acts like Listen for Unix networks.

The network must be "unix" or "unixpacket".

### `ListenUnixgram`

```go
func ListenUnixgram(network string, laddr *UnixAddr) (*UnixConn, error)
```

ListenUnixgram acts like ListenPacket for Unix networks.

The network must be "unixgram".

### `LookupAddr`

```go
func LookupAddr(addr string) (names []string, err error)
```

LookupAddr performs a reverse lookup for the given address, returning a list of names mapping to that address.

The returned names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

When using the host C library resolver, at most one result will be returned. To bypass the host resolver, use a custom Resolver.

LookupAddr uses context.Background internally; to specify the context, use Resolver.LookupAddr.

### `LookupCNAME`

```go
func LookupCNAME(host string) (cname string, err error)
```

LookupCNAME returns the canonical name for the given host. Callers that do not care about the canonical name can call LookupHost or LookupIP directly; both take care of resolving the canonical name as part of the lookup.

A canonical name is the final name after following zero or more CNAME records. LookupCNAME does not return an error if host does not contain DNS "CNAME" records, as long as host resolves to address records.

The returned canonical name is validated to be a properly formatted presentation-format domain name.

LookupCNAME uses context.Background internally; to specify the context, use Resolver.LookupCNAME.

### `LookupHost`

```go
func LookupHost(host string) (addrs []string, err error)
```

LookupHost looks up the given host using the local resolver. It returns a slice of that host's addresses.

LookupHost uses context.Background internally; to specify the context, use Resolver.LookupHost.

### `LookupIP`

```go
func LookupIP(host string) ([]IP, error)
```

LookupIP looks up host using the local resolver. It returns a slice of that host's IPv4 and IPv6 addresses.

### `LookupMX`

```go
func LookupMX(name string) ([]*MX, error)
```

LookupMX returns the DNS MX records for the given domain name sorted by preference.

The returned mail server names are validated to be properly formatted presentation-format domain names, or numeric IP addresses. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

LookupMX uses context.Background internally; to specify the context, use Resolver.LookupMX.

### `LookupNS`

```go
func LookupNS(name string) ([]*NS, error)
```

LookupNS returns the DNS NS records for the given domain name.

The returned name server names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

LookupNS uses context.Background internally; to specify the context, use Resolver.LookupNS.

### `LookupPort`

```go
func LookupPort(network, service string) (port int, err error)
```

LookupPort looks up the port for the given network and service.

LookupPort uses context.Background internally; to specify the context, use Resolver.LookupPort.

### `LookupSRV`

```go
func LookupSRV(service, proto, name string) (cname string, addrs []*SRV, err error)
```

LookupSRV tries to resolve an SRV query of the given service, protocol, and domain name. The proto is "tcp" or "udp". The returned records are sorted by priority and randomized by weight within a priority.

LookupSRV constructs the DNS name to look up following RFC 2782. That is, it looks up _service._proto.name. To accommodate services publishing SRV records under non-standard names, if both service and proto are empty strings, LookupSRV looks up name directly.

The returned cname is the owner name from the first SRV answer record, which is typically the constructed DNS name (_service._proto.name) but may differ if CNAME records redirect the query to another name.

The returned service names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

### `LookupTXT`

```go
func LookupTXT(name string) ([]string, error)
```

LookupTXT returns the DNS TXT records for the given domain name.

If a DNS TXT record holds multiple strings, they are concatenated as a single string.

LookupTXT uses context.Background internally; to specify the context, use Resolver.LookupTXT.

### `ParseCIDR`

```go
func ParseCIDR(s string) (IP, *IPNet, error)
```

ParseCIDR parses s as a CIDR notation IP address and prefix length, like "192.0.2.0/24" or "2001:db8::/32", as defined in RFC 4632 and RFC 4291.

It returns the IP address and the network implied by the IP and prefix length. For example, ParseCIDR("192.0.2.1/24") returns the IP address 192.0.2.1 and the network 192.0.2.0/24.

### `ParseMAC`

```go
func ParseMAC(s string) (hw HardwareAddr, err error)
```

ParseMAC parses s as an IEEE 802 MAC-48, EUI-48, EUI-64, or a 20-octet IP over InfiniBand link-layer address using one of the following formats:

    00:00:5e:00:53:01
    02:00:5e:10:00:00:00:01
    00:00:00:00:fe:80:00:00:00:00:00:00:02:00:5e:10:00:00:00:01
    00-00-5e-00-53-01
    02-00-5e-10-00-00-00-01
    00-00-00-00-fe-80-00-00-00-00-00-00-02-00-5e-10-00-00-00-01
    0000.5e00.5301
    0200.5e10.0000.0001
    0000.0000.fe80.0000.0000.0000.0200.5e10.0000.0001
    00005e005301

### `Pipe`

```go
func Pipe() (Conn, Conn)
```

Pipe creates a synchronous, in-memory, full duplex network connection; both ends implement the Conn interface. Reads on one end are matched with writes on the other, copying data directly between the two; there is no internal buffering.

### `ResolveIPAddr`

```go
func ResolveIPAddr(network, address string) (*IPAddr, error)
```

ResolveIPAddr returns an address of IP end point.

The network must be an IP network name.

If the host in the address parameter is not a literal IP address, ResolveIPAddr resolves the address to an address of IP end point. Otherwise, it parses the address as a literal IP address. The address parameter can use a host name, but this is not recommended, because it will return at most one of the host name's IP addresses.

See func Dial for a description of the network and address parameters.

### `ResolveTCPAddr`

```go
func ResolveTCPAddr(network, address string) (*TCPAddr, error)
```

ResolveTCPAddr returns an address of TCP end point.

The network must be a TCP network name.

If the host in the address parameter is not a literal IP address or the port is not a literal port number, ResolveTCPAddr resolves the address to an address of TCP end point. Otherwise, it parses the address as a pair of literal IP address and port number. The address parameter can use a host name, but this is not recommended, because it will return at most one of the host name's IP addresses.

See func Dial for a description of the network and address parameters.

### `ResolveUDPAddr`

```go
func ResolveUDPAddr(network, address string) (*UDPAddr, error)
```

ResolveUDPAddr returns an address of UDP end point.

The network must be a UDP network name.

If the host in the address parameter is not a literal IP address or the port is not a literal port number, ResolveUDPAddr resolves the address to an address of UDP end point. Otherwise, it parses the address as a pair of literal IP address and port number. The address parameter can use a host name, but this is not recommended, because it will return at most one of the host name's IP addresses.

See func Dial for a description of the network and address parameters.

### `ResolveUnixAddr`

```go
func ResolveUnixAddr(network, address string) (*UnixAddr, error)
```

ResolveUnixAddr returns an address of Unix domain socket end point.

The network must be a Unix network name.

See func Dial for a description of the network and address parameters.

### `SplitHostPort`

```go
func SplitHostPort(hostport string) (host, port string, err error)
```

SplitHostPort splits a network address of the form "host:port", "host%zone:port", "[host]:port" or "[host%zone]:port" into host or host%zone and port.

A literal IPv6 address in hostport must be enclosed in square brackets, as in "[::1]:80", "[::1%lo0]:80".

See func Dial for a description of the hostport parameter, and host and port results.

---

## 六、类型

### `type Addr`

```go
type Addr interface {
	Network() string // name of the network (for example, "tcp", "udp")
	String() string  // string form of address (for example, "192.0.2.1:25", "[2001:db8::1]:80")
}
```

Addr represents a network end point address.

The two methods Addr.Network and Addr.String conventionally return strings that can be passed as the arguments to Dial, but the exact form and meaning of the strings is up to the implementation.

### `type AddrError`

```go
type AddrError struct {
	Err  string
	Addr string
}
```

#### `AddrError.Error`

```go
func (e *AddrError) Error() string
```

#### `AddrError.Temporary`

```go
func (e *AddrError) Temporary() bool
```

#### `AddrError.Timeout`

```go
func (e *AddrError) Timeout() bool
```

### `type Buffers`

```go
type Buffers [][]byte
```

Buffers contains zero or more runs of bytes to write.

On certain machines, for certain types of connections, this is optimized into an OS-specific batch write operation (such as "writev").

#### `Buffers.Read`

```go
func (v *Buffers) Read(p []byte) (n int, err error)
```

Read from the buffers.

Read implements io.Reader for Buffers.

Read modifies the slice v as well as v[i] for 0 <= i < len(v), but does not modify v[i][j] for any i, j.

#### `Buffers.WriteTo`

```go
func (v *Buffers) WriteTo(w io.Writer) (n int64, err error)
```

WriteTo writes contents of the buffers to w.

WriteTo implements io.WriterTo for Buffers.

WriteTo modifies the slice v as well as v[i] for 0 <= i < len(v), but does not modify v[i][j] for any i, j.

### `type Conn`

```go
type Conn interface {
	// Read reads data from the connection.
	// Read can be made to time out and return an error after a fixed
	// time limit; see SetDeadline and SetReadDeadline.
	Read(b []byte) (n int, err error)

	// Write writes data to the connection.
	// Write can be made to time out and return an error after a fixed
	// time limit; see SetDeadline and SetWriteDeadline.
	Write(b []byte) (n int, err error)

	// Close closes the connection.
	// Any blocked Read or Write operations will be unblocked and return errors.
	// Close may or may not block until any buffered data is sent;
	// for TCP connections see [*TCPConn.SetLinger].
	Close() error

	// LocalAddr returns the local network address, if known.
	LocalAddr() Addr

	// RemoteAddr returns the remote network address, if known.
	RemoteAddr() Addr

	// SetDeadline sets the read and write deadlines associated
	// with the connection. It is equivalent to calling both
	// SetReadDeadline and SetWriteDeadline.
	//
	// A deadline is an absolute time after which I/O operations
	// fail instead of blocking. The deadline applies to all future
	// and pending I/O, not just the immediately following call to
	// Read or Write. After a deadline has been exceeded, the
	// connection can be refreshed by setting a deadline in the future.
	//
	// If the deadline is exceeded a call to Read or Write or to other
	// I/O methods will return an error that wraps os.ErrDeadlineExceeded.
	// This can be tested using errors.Is(err, os.ErrDeadlineExceeded).
	// The error's Timeout method will return true, but note that there
	// are other possible errors for which the Timeout method will
	// return true even if the deadline has not been exceeded.
	//
	// An idle timeout can be implemented by repeatedly extending
	// the deadline after successful Read or Write calls.
	//
	// A zero value for t means I/O operations will not time out.
	SetDeadline(t time.Time) error

	// SetReadDeadline sets the deadline for future Read calls
	// and any currently-blocked Read call.
	// A zero value for t means Read will not time out.
	SetReadDeadline(t time.Time) error

	// SetWriteDeadline sets the deadline for future Write calls
	// and any currently-blocked Write call.
	// Even if write times out, it may return n > 0, indicating that
	// some of the data was successfully written.
	// A zero value for t means Write will not time out.
	SetWriteDeadline(t time.Time) error
}
```

Conn is a generic stream-oriented network connection.

Multiple goroutines may invoke methods on a Conn simultaneously.

### `type DNSConfigError`

```go
type DNSConfigError struct {
	Err error
}
```

DNSConfigError represents an error reading the machine's DNS configuration. (No longer used; kept for compatibility.)

#### `DNSConfigError.Error`

```go
func (e *DNSConfigError) Error() string
```

#### `DNSConfigError.Temporary`

```go
func (e *DNSConfigError) Temporary() bool
```

#### `DNSConfigError.Timeout`

```go
func (e *DNSConfigError) Timeout() bool
```

#### `DNSConfigError.Unwrap`

```go
func (e *DNSConfigError) Unwrap() error
```

### `type DNSError`

```go
type DNSError struct {
	UnwrapErr   error  // error returned by the [DNSError.Unwrap] method, might be nil
	Err         string // description of the error
	Name        string // name looked for
	Server      string // server used
	IsTimeout   bool   // if true, timed out; not all timeouts set this
	IsTemporary bool   // if true, error is temporary; not all errors set this

	// IsNotFound is set to true when the requested name does not
	// contain any records of the requested type (data not found),
	// or the name itself was not found (NXDOMAIN).
	IsNotFound bool
}
```

DNSError represents a DNS lookup error.

#### `DNSError.Error`

```go
func (e *DNSError) Error() string
```

#### `DNSError.Temporary`

```go
func (e *DNSError) Temporary() bool
```

Temporary reports whether the DNS error is known to be temporary. This is not always known; a DNS lookup may fail due to a temporary error and return a DNSError for which Temporary returns false.

#### `DNSError.Timeout`

```go
func (e *DNSError) Timeout() bool
```

Timeout reports whether the DNS lookup is known to have timed out. This is not always known; a DNS lookup may fail due to a timeout and return a DNSError for which Timeout returns false.

#### `DNSError.Unwrap`

```go
func (e *DNSError) Unwrap() error
```

Unwrap returns e.UnwrapErr.

### `type Dialer`

```go
type Dialer struct {
	// Timeout is the maximum amount of time a dial will wait for
	// a connect to complete. If Deadline is also set, it may fail
	// earlier.
	//
	// The default is no timeout.
	//
	// When using TCP and dialing a host name with multiple IP
	// addresses, the timeout may be divided between them.
	//
	// With or without a timeout, the operating system may impose
	// its own earlier timeout. For instance, TCP timeouts are
	// often around 3 minutes.
	Timeout time.Duration

	// Deadline is the absolute point in time after which dials
	// will fail. If Timeout is set, it may fail earlier.
	// Zero means no deadline, or dependent on the operating system
	// as with the Timeout option.
	Deadline time.Time

	// LocalAddr is the local address to use when dialing an
	// address. The address must be of a compatible type for the
	// network being dialed.
	// If nil, a local address is automatically chosen.
	LocalAddr Addr

	// DualStack previously enabled RFC 6555 Fast Fallback
	// support, also known as "Happy Eyeballs", in which IPv4 is
	// tried soon if IPv6 appears to be misconfigured and
	// hanging.
	//
	// Deprecated: Fast Fallback is enabled by default. To
	// disable, set FallbackDelay to a negative value.
	DualStack bool

	// FallbackDelay specifies the length of time to wait before
	// spawning a RFC 6555 Fast Fallback connection.
	//
	// When dialing "tcp" and both IPv6 and IPv4 addresses are
	// available, the address family of the first resolved address
	// is treated as the primary. After FallbackDelay, a connection
	// attempt to the other address family is started if the primary
	// connection has not yet succeeded.
	//
	// If zero, a default delay of 300ms is used.
	// A negative value disables Fast Fallback support.
	FallbackDelay time.Duration

	// KeepAlive specifies the interval between keep-alive
	// probes for an active network connection.
	//
	// KeepAlive is ignored if KeepAliveConfig.Enable is true.
	//
	// If zero, keep-alive probes are sent with a default value
	// (currently 15 seconds), if supported by the protocol and operating
	// system. Network protocols or operating systems that do
	// not support keep-alive ignore this field.
	// If negative, keep-alive probes are disabled.
	KeepAlive time.Duration

	// KeepAliveConfig specifies the keep-alive probe configuration
	// for an active network connection, when supported by the
	// protocol and operating system.
	//
	// If KeepAliveConfig.Enable is true, keep-alive probes are enabled.
	// If KeepAliveConfig.Enable is false and KeepAlive is negative,
	// keep-alive probes are disabled.
	KeepAliveConfig KeepAliveConfig

	// Resolver optionally specifies an alternate resolver to use.
	Resolver *Resolver

	// Cancel is an optional channel whose closure indicates that
	// the dial should be canceled. Not all types of dials support
	// cancellation.
	//
	// Deprecated: Use DialContext instead.
	Cancel <-chan struct{}

	// If Control is not nil, it is called after creating the network
	// connection but before actually dialing.
	//
	// Network and address parameters passed to Control function are not
	// necessarily the ones passed to Dial. Calling Dial with TCP networks
	// will cause the Control function to be called with "tcp4" or "tcp6",
	// UDP networks become "udp4" or "udp6", IP networks become "ip4" or "ip6",
	// and other known networks are passed as-is.
	//
	// Control is ignored if ControlContext is not nil.
	Control func(network, address string, c syscall.RawConn) error

	// If ControlContext is not nil, it is called after creating the network
	// connection but before actually dialing.
	//
	// Network and address parameters passed to ControlContext function are not
	// necessarily the ones passed to Dial. Calling Dial with TCP networks
	// will cause the ControlContext function to be called with "tcp4" or "tcp6",
	// UDP networks become "udp4" or "udp6", IP networks become "ip4" or "ip6",
	// and other known networks are passed as-is.
	//
	// If ControlContext is not nil, Control is ignored.
	ControlContext func(ctx context.Context, network, address string, c syscall.RawConn) error

	// Has unexported fields.
}
```

A Dialer contains options for connecting to an address.

The zero value for each field is equivalent to dialing without that option. Dialing with the zero value of Dialer is therefore equivalent to just calling the Dial function.

It is safe to call Dialer's methods concurrently.

#### `Dialer.Dial`

```go
func (d *Dialer) Dial(network, address string) (Conn, error)
```

Dial connects to the address on the named network.

See func Dial for a description of the network and address parameters.

Dial uses context.Background internally; to specify the context, use Dialer.DialContext.

#### `Dialer.DialContext`

```go
func (d *Dialer) DialContext(ctx context.Context, network, address string) (Conn, error)
```

DialContext connects to the address on the named network using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

When using TCP, and the host in the address parameter resolves to multiple network addresses, any dial timeout (from d.Timeout or ctx) is spread over each consecutive dial, such that each is given an appropriate fraction of the time to connect. For example, if a host has 4 IP addresses and the timeout is 1 minute, the connect to each single address will be given 15 seconds to complete before trying the next one.

See func Dial for a description of the network and address parameters.

#### `Dialer.DialIP`

```go
func (d *Dialer) DialIP(ctx context.Context, network string, laddr netip.Addr, raddr netip.Addr) (*IPConn, error)
```

DialIP acts like Dial for IP networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be an IP network name; see func Dial for details.

#### `Dialer.DialTCP`

```go
func (d *Dialer) DialTCP(ctx context.Context, network string, laddr netip.AddrPort, raddr netip.AddrPort) (*TCPConn, error)
```

DialTCP acts like Dial for TCP networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be a TCP network name; see func Dial for details.

#### `Dialer.DialUDP`

```go
func (d *Dialer) DialUDP(ctx context.Context, network string, laddr netip.AddrPort, raddr netip.AddrPort) (*UDPConn, error)
```

DialUDP acts like Dial for UDP networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be a UDP network name; see func Dial for details.

#### `Dialer.DialUnix`

```go
func (d *Dialer) DialUnix(ctx context.Context, network string, laddr *UnixAddr, raddr *UnixAddr) (*UnixConn, error)
```

DialUnix acts like Dial for Unix networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be a Unix network name; see func Dial for details.

#### `Dialer.MultipathTCP`

```go
func (d *Dialer) MultipathTCP() bool
```

MultipathTCP reports whether MPTCP will be used.

This method doesn't check if MPTCP is supported by the operating system or not.

#### `Dialer.SetMultipathTCP`

```go
func (d *Dialer) SetMultipathTCP(use bool)
```

SetMultipathTCP directs the Dial methods to use, or not use, MPTCP, if supported by the operating system. This method overrides the system default and the GODEBUG=multipathtcp=... setting if any.

If MPTCP is not available on the host or not supported by the server, the Dial methods will fall back to TCP.

### `type Error`

```go
type Error interface {
	error
	Timeout() bool // Is the error a timeout?

	// Deprecated: Temporary errors are not well-defined.
	// Most "temporary" errors are timeouts, and the few exceptions are surprising.
	// Do not use this method.
	Temporary() bool
}
```

An Error represents a network error.

### `type Flags`

```go
type Flags uint
```

```go
const (
	FlagUp           Flags = 1 << iota // interface is administratively up
	FlagBroadcast                      // interface supports broadcast access capability
	FlagLoopback                       // interface is a loopback interface
	FlagPointToPoint                   // interface belongs to a point-to-point link
	FlagMulticast                      // interface supports multicast access capability
	FlagRunning                        // interface is in running state
)
```

#### `Flags.String`

```go
func (f Flags) String() string
```

### `type HardwareAddr`

```go
type HardwareAddr []byte
```

A HardwareAddr represents a physical hardware address.

#### `HardwareAddr.String`

```go
func (a HardwareAddr) String() string
```

### `type IP`

```go
type IP []byte
```

An IP is a single IP address, a slice of bytes. Functions in this package accept either 4-byte (IPv4) or 16-byte (IPv6) slices as input.

Note that in this documentation, referring to an IP address as an IPv4 address or an IPv6 address is a semantic property of the address, not just the length of the byte slice: a 16-byte slice can still be an IPv4 address.

*构造与相关函数（包级，返回 `IP`）—— 共 2 个*

#### `IPv4`

```go
func IPv4(a, b, c, d byte) IP
```

IPv4 returns the IP address (in 16-byte form) of the IPv4 address a.b.c.d.

#### `ParseIP`

```go
func ParseIP(s string) IP
```

ParseIP parses s as an IP address, returning the result. The string s can be in IPv4 dotted decimal ("192.0.2.1"), IPv6 ("2001:db8::68"), or IPv4-mapped IPv6 ("::ffff:192.0.2.1") form. If s is not a valid textual representation of an IP address, ParseIP returns nil. The returned address is always 16 bytes, IPv4 addresses are returned in IPv4-mapped IPv6 form.

#### `IP.AppendText`

```go
func (ip IP) AppendText(b []byte) ([]byte, error)
```

AppendText implements the encoding.TextAppender interface. The encoding is the same as returned by IP.String, with one exception: When len(ip) is zero, it appends nothing.

#### `IP.DefaultMask`

```go
func (ip IP) DefaultMask() IPMask
```

DefaultMask returns the default IP mask for the IP address ip. Only IPv4 addresses have default masks; DefaultMask returns nil if ip is not a valid IPv4 address.

#### `IP.Equal`

```go
func (ip IP) Equal(x IP) bool
```

Equal reports whether ip and x are the same IP address. An IPv4 address and that same address in IPv6 form are considered to be equal.

#### `IP.IsGlobalUnicast`

```go
func (ip IP) IsGlobalUnicast() bool
```

IsGlobalUnicast reports whether ip is a global unicast address.

The identification of global unicast addresses uses address type identification as defined in RFC 1122, RFC 4632 and RFC 4291 with the exception of IPv4 directed broadcast addresses. It returns true even if ip is in IPv4 private address space or local IPv6 unicast address space.

#### `IP.IsInterfaceLocalMulticast`

```go
func (ip IP) IsInterfaceLocalMulticast() bool
```

IsInterfaceLocalMulticast reports whether ip is an interface-local multicast address.

#### `IP.IsLinkLocalMulticast`

```go
func (ip IP) IsLinkLocalMulticast() bool
```

IsLinkLocalMulticast reports whether ip is a link-local multicast address.

#### `IP.IsLinkLocalUnicast`

```go
func (ip IP) IsLinkLocalUnicast() bool
```

IsLinkLocalUnicast reports whether ip is a link-local unicast address.

#### `IP.IsLoopback`

```go
func (ip IP) IsLoopback() bool
```

IsLoopback reports whether ip is a loopback address.

#### `IP.IsMulticast`

```go
func (ip IP) IsMulticast() bool
```

IsMulticast reports whether ip is a multicast address.

#### `IP.IsPrivate`

```go
func (ip IP) IsPrivate() bool
```

IsPrivate reports whether ip is a private address, according to RFC 1918 (IPv4 addresses) and RFC 4193 (IPv6 addresses). That is, it reports whether ip is in 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, or fc00::/7.

IsPrivate does not describe a security property of addresses, and should not be used for access control.

#### `IP.IsUnspecified`

```go
func (ip IP) IsUnspecified() bool
```

IsUnspecified reports whether ip is an unspecified address, either the IPv4 address "0.0.0.0" or the IPv6 address "::".

#### `IP.MarshalText`

```go
func (ip IP) MarshalText() ([]byte, error)
```

MarshalText implements the encoding.TextMarshaler interface. The encoding is the same as returned by IP.String, with one exception: When len(ip) is zero, it returns an empty slice.

#### `IP.Mask`

```go
func (ip IP) Mask(mask IPMask) IP
```

Mask returns the result of masking the IP address ip with mask.

#### `IP.String`

```go
func (ip IP) String() string
```

String returns the string form of the IP address ip. It returns one of 4 forms:
  - "<nil>", if ip has length 0
  - dotted decimal ("192.0.2.1"), if ip is an IPv4 or IP4-mapped IPv6
    address
  - IPv6 conforming to RFC 5952 ("2001:db8::1"), if ip is a valid IPv6
    address
  - the hexadecimal form of ip, without punctuation, if no other cases apply

#### `IP.To16`

```go
func (ip IP) To16() IP
```

To16 converts the IP address ip to a 16-byte representation. If ip is not an IP address (it is the wrong length), To16 returns nil.

#### `IP.To4`

```go
func (ip IP) To4() IP
```

To4 converts the IPv4 address ip to a 4-byte representation. If ip is not an IPv4 address, To4 returns nil.

#### `IP.UnmarshalText`

```go
func (ip *IP) UnmarshalText(text []byte) error
```

UnmarshalText implements the encoding.TextUnmarshaler interface. The IP address is expected in a form accepted by ParseIP.

### `type IPAddr`

```go
type IPAddr struct {
	IP   IP
	Zone string // IPv6 scoped addressing zone
}
```

IPAddr represents the address of an IP end point.

#### `IPAddr.Network`

```go
func (a *IPAddr) Network() string
```

Network returns the address's network name, "ip".

#### `IPAddr.String`

```go
func (a *IPAddr) String() string
```

### `type IPConn`

```go
type IPConn struct {
	// Has unexported fields.
}
```

IPConn is the implementation of the Conn and PacketConn interfaces for IP network connections.

#### `IPConn.Close`

```go
func (c *IPConn) Close() error
```

Close closes the connection.

#### `IPConn.File`

```go
func (c *IPConn) File() (f *os.File, err error)
```

File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.

#### `IPConn.LocalAddr`

```go
func (c *IPConn) LocalAddr() Addr
```

LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.

#### `IPConn.Read`

```go
func (c *IPConn) Read(b []byte) (int, error)
```

Read implements the Conn Read method.

#### `IPConn.ReadFrom`

```go
func (c *IPConn) ReadFrom(b []byte) (int, Addr, error)
```

ReadFrom implements the PacketConn ReadFrom method.

#### `IPConn.ReadFromIP`

```go
func (c *IPConn) ReadFromIP(b []byte) (int, *IPAddr, error)
```

ReadFromIP acts like ReadFrom but returns an IPAddr.

#### `IPConn.ReadMsgIP`

```go
func (c *IPConn) ReadMsgIP(b, oob []byte) (n, oobn, flags int, addr *IPAddr, err error)
```

ReadMsgIP reads a message from c, copying the payload into b and the associated out-of-band data into oob. It returns the number of bytes copied into b, the number of bytes copied into oob, the flags that were set on the message and the source address of the message.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.

#### `IPConn.RemoteAddr`

```go
func (c *IPConn) RemoteAddr() Addr
```

RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.

#### `IPConn.SetDeadline`

```go
func (c *IPConn) SetDeadline(t time.Time) error
```

SetDeadline implements the Conn SetDeadline method.

#### `IPConn.SetReadBuffer`

```go
func (c *IPConn) SetReadBuffer(bytes int) error
```

SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.

#### `IPConn.SetReadDeadline`

```go
func (c *IPConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline implements the Conn SetReadDeadline method.

#### `IPConn.SetWriteBuffer`

```go
func (c *IPConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.

#### `IPConn.SetWriteDeadline`

```go
func (c *IPConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline implements the Conn SetWriteDeadline method.

#### `IPConn.SyscallConn`

```go
func (c *IPConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

#### `IPConn.Write`

```go
func (c *IPConn) Write(b []byte) (int, error)
```

Write implements the Conn Write method.

#### `IPConn.WriteMsgIP`

```go
func (c *IPConn) WriteMsgIP(b, oob []byte, addr *IPAddr) (n, oobn int, err error)
```

WriteMsgIP writes a message to addr via c, copying the payload from b and the associated out-of-band data from oob. It returns the number of payload and out-of-band bytes written.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.

#### `IPConn.WriteTo`

```go
func (c *IPConn) WriteTo(b []byte, addr Addr) (int, error)
```

WriteTo implements the PacketConn WriteTo method.

#### `IPConn.WriteToIP`

```go
func (c *IPConn) WriteToIP(b []byte, addr *IPAddr) (int, error)
```

WriteToIP acts like IPConn.WriteTo but takes an IPAddr.

### `type IPMask`

```go
type IPMask []byte
```

An IPMask is a bitmask that can be used to manipulate IP addresses for IP addressing and routing.

See type IPNet and func ParseCIDR for details.

*构造与相关函数（包级，返回 `IPMask`）—— 共 2 个*

#### `CIDRMask`

```go
func CIDRMask(ones, bits int) IPMask
```

CIDRMask returns an IPMask consisting of 'ones' 1 bits followed by 0s up to a total length of 'bits' bits. For a mask of this form, CIDRMask is the inverse of IPMask.Size.

#### `IPv4Mask`

```go
func IPv4Mask(a, b, c, d byte) IPMask
```

IPv4Mask returns the IP mask (in 4-byte form) of the IPv4 mask a.b.c.d.

#### `IPMask.Size`

```go
func (m IPMask) Size() (ones, bits int)
```

Size returns the number of leading ones and total bits in the mask. If the mask is not in the canonical form--ones followed by zeros--then Size returns 0, 0.

#### `IPMask.String`

```go
func (m IPMask) String() string
```

String returns the hexadecimal form of m, with no punctuation.

### `type IPNet`

```go
type IPNet struct {
	IP   IP     // network number
	Mask IPMask // network mask
}
```

An IPNet represents an IP network.

#### `IPNet.Contains`

```go
func (n *IPNet) Contains(ip IP) bool
```

Contains reports whether the network includes ip.

#### `IPNet.Network`

```go
func (n *IPNet) Network() string
```

Network returns the address's network name, "ip+net".

#### `IPNet.String`

```go
func (n *IPNet) String() string
```

String returns the CIDR notation of n like "192.0.2.0/24" or "2001:db8::/48" as defined in RFC 4632 and RFC 4291. If the mask is not in the canonical form, it returns the string which consists of an IP address, followed by a slash character and a mask expressed as hexadecimal form with no punctuation like "198.51.100.0/c000ff00".

### `type Interface`

```go
type Interface struct {
	Index        int          // positive integer that starts at one, zero is never used
	MTU          int          // maximum transmission unit
	Name         string       // e.g., "en0", "lo0", "eth0.100"; may be the empty string
	HardwareAddr HardwareAddr // IEEE MAC-48, EUI-48 and EUI-64 form
	Flags        Flags        // e.g., FlagUp, FlagLoopback, FlagMulticast
}
```

Interface represents a mapping between network interface name and index. It also represents network interface facility information.

#### `Interface.Addrs`

```go
func (ifi *Interface) Addrs() ([]Addr, error)
```

Addrs returns a list of unicast interface addresses for a specific interface.

#### `Interface.MulticastAddrs`

```go
func (ifi *Interface) MulticastAddrs() ([]Addr, error)
```

MulticastAddrs returns a list of multicast, joined group addresses for a specific interface.

### `type InvalidAddrError`

```go
type InvalidAddrError string
```

#### `InvalidAddrError.Error`

```go
func (e InvalidAddrError) Error() string
```

#### `InvalidAddrError.Temporary`

```go
func (e InvalidAddrError) Temporary() bool
```

#### `InvalidAddrError.Timeout`

```go
func (e InvalidAddrError) Timeout() bool
```

### `type KeepAliveConfig`

```go
type KeepAliveConfig struct {
	// If Enable is true, keep-alive probes are enabled.
	Enable bool

	// Idle is the time that the connection must be idle before
	// the first keep-alive probe is sent.
	// If zero, a default value of 15 seconds is used.
	Idle time.Duration

	// Interval is the time between keep-alive probes.
	// If zero, a default value of 15 seconds is used.
	Interval time.Duration

	// Count is the maximum number of keep-alive probes that
	// can go unanswered before dropping a connection.
	// If zero, a default value of 9 is used.
	Count int
}
```

KeepAliveConfig contains TCP keep-alive options.

If the Idle, Interval, or Count fields are zero, a default value is chosen. If a field is negative, the corresponding socket-level option will be left unchanged.

Note that prior to Windows 10 version 1709, neither setting Idle and Interval separately nor changing Count (which is usually 10) is supported. Therefore, it's recommended to set both Idle and Interval to non-negative values in conjunction with a -1 for Count on those old Windows if you intend to customize the TCP keep-alive settings. By contrast, if only one of Idle and Interval is set to a non-negative value, the other will be set to the system default value, and ultimately, set both Idle and Interval to negative values if you want to leave them unchanged.

Note that Solaris and its derivatives do not support setting Interval to a non-negative value and Count to a negative value, or vice-versa.

### `type ListenConfig`

```go
type ListenConfig struct {
	// If Control is not nil, it is called after creating the network
	// connection but before binding it to the operating system.
	//
	// Network and address parameters passed to Control function are not
	// necessarily the ones passed to Listen. Calling Listen with TCP networks
	// will cause the Control function to be called with "tcp4" or "tcp6",
	// UDP networks become "udp4" or "udp6", IP networks become "ip4" or "ip6",
	// and other known networks are passed as-is.
	Control func(network, address string, c syscall.RawConn) error

	// KeepAlive specifies the keep-alive period for network
	// connections accepted by this listener.
	//
	// KeepAlive is ignored if KeepAliveConfig.Enable is true.
	//
	// If zero, keep-alive are enabled if supported by the protocol
	// and operating system. Network protocols or operating systems
	// that do not support keep-alive ignore this field.
	// If negative, keep-alive are disabled.
	KeepAlive time.Duration

	// KeepAliveConfig specifies the keep-alive probe configuration
	// for an active network connection, when supported by the
	// protocol and operating system.
	//
	// If KeepAliveConfig.Enable is true, keep-alive probes are enabled.
	// If KeepAliveConfig.Enable is false and KeepAlive is negative,
	// keep-alive probes are disabled.
	KeepAliveConfig KeepAliveConfig

	// Has unexported fields.
}
```

ListenConfig contains options for listening to an address.

#### `ListenConfig.Listen`

```go
func (lc *ListenConfig) Listen(ctx context.Context, network, address string) (Listener, error)
```

Listen announces on the local network address.

See func Listen for a description of the network and address parameters.

The ctx argument is used while resolving the address on which to listen; it does not affect the returned Listener.

#### `ListenConfig.ListenPacket`

```go
func (lc *ListenConfig) ListenPacket(ctx context.Context, network, address string) (PacketConn, error)
```

ListenPacket announces on the local network address.

See func ListenPacket for a description of the network and address parameters.

The ctx argument is used while resolving the address on which to listen; it does not affect the returned PacketConn.

#### `ListenConfig.MultipathTCP`

```go
func (lc *ListenConfig) MultipathTCP() bool
```

MultipathTCP reports whether MPTCP will be used.

This method doesn't check if MPTCP is supported by the operating system or not.

#### `ListenConfig.SetMultipathTCP`

```go
func (lc *ListenConfig) SetMultipathTCP(use bool)
```

SetMultipathTCP directs the Listen method to use, or not use, MPTCP, if supported by the operating system. This method overrides the system default and the GODEBUG=multipathtcp=... setting if any.

If MPTCP is not available on the host or not supported by the client, the Listen method will fall back to TCP.

### `type Listener`

```go
type Listener interface {
	// Accept waits for and returns the next connection to the listener.
	Accept() (Conn, error)

	// Close closes the listener.
	// Any blocked Accept operations will be unblocked and return errors.
	Close() error

	// Addr returns the listener's network address.
	Addr() Addr
}
```

A Listener is a generic network listener for stream-oriented protocols.

Multiple goroutines may invoke methods on a Listener simultaneously.

### `type MX`

```go
type MX struct {
	Host string
	Pref uint16
}
```

An MX represents a single DNS MX record.

### `type NS`

```go
type NS struct {
	Host string
}
```

An NS represents a single DNS NS record.

### `type OpError`

```go
type OpError struct {
	// Op is the operation which caused the error, such as
	// "read" or "write".
	Op string

	// Net is the network type on which this error occurred,
	// such as "tcp" or "udp6".
	Net string

	// For operations involving a remote network connection, like
	// Dial, Read, or Write, Source is the corresponding local
	// network address.
	Source Addr

	// Addr is the network address for which this error occurred.
	// For local operations, like Listen or SetDeadline, Addr is
	// the address of the local endpoint being manipulated.
	// For operations involving a remote network connection, like
	// Dial, Read, or Write, Addr is the remote address of that
	// connection.
	Addr Addr

	// Err is the error that occurred during the operation.
	// The Error method panics if the error is nil.
	Err error
}
```

OpError is the error type usually returned by functions in the net package. It describes the operation, network type, and address of an error.

#### `OpError.Error`

```go
func (e *OpError) Error() string
```

#### `OpError.Temporary`

```go
func (e *OpError) Temporary() bool
```

#### `OpError.Timeout`

```go
func (e *OpError) Timeout() bool
```

#### `OpError.Unwrap`

```go
func (e *OpError) Unwrap() error
```

### `type PacketConn`

```go
type PacketConn interface {
	// ReadFrom reads a packet from the connection,
	// copying the payload into p. It returns the number of
	// bytes copied into p and the return address that
	// was on the packet.
	// It returns the number of bytes read (0 <= n <= len(p))
	// and any error encountered. Callers should always process
	// the n > 0 bytes returned before considering the error err.
	// ReadFrom can be made to time out and return an error after a
	// fixed time limit; see SetDeadline and SetReadDeadline.
	ReadFrom(p []byte) (n int, addr Addr, err error)

	// WriteTo writes a packet with payload p to addr.
	// WriteTo can be made to time out and return an Error after a
	// fixed time limit; see SetDeadline and SetWriteDeadline.
	// On packet-oriented connections, write timeouts are rare.
	WriteTo(p []byte, addr Addr) (n int, err error)

	// Close closes the connection.
	// Any blocked ReadFrom or WriteTo operations will be unblocked and return errors.
	Close() error

	// LocalAddr returns the local network address, if known.
	LocalAddr() Addr

	// SetDeadline sets the read and write deadlines associated
	// with the connection. It is equivalent to calling both
	// SetReadDeadline and SetWriteDeadline.
	//
	// A deadline is an absolute time after which I/O operations
	// fail instead of blocking. The deadline applies to all future
	// and pending I/O, not just the immediately following call to
	// Read or Write. After a deadline has been exceeded, the
	// connection can be refreshed by setting a deadline in the future.
	//
	// If the deadline is exceeded a call to Read or Write or to other
	// I/O methods will return an error that wraps os.ErrDeadlineExceeded.
	// This can be tested using errors.Is(err, os.ErrDeadlineExceeded).
	// The error's Timeout method will return true, but note that there
	// are other possible errors for which the Timeout method will
	// return true even if the deadline has not been exceeded.
	//
	// An idle timeout can be implemented by repeatedly extending
	// the deadline after successful ReadFrom or WriteTo calls.
	//
	// A zero value for t means I/O operations will not time out.
	SetDeadline(t time.Time) error

	// SetReadDeadline sets the deadline for future ReadFrom calls
	// and any currently-blocked ReadFrom call.
	// A zero value for t means ReadFrom will not time out.
	SetReadDeadline(t time.Time) error

	// SetWriteDeadline sets the deadline for future WriteTo calls
	// and any currently-blocked WriteTo call.
	// Even if write times out, it may return n > 0, indicating that
	// some of the data was successfully written.
	// A zero value for t means WriteTo will not time out.
	SetWriteDeadline(t time.Time) error
}
```

PacketConn is a generic packet-oriented network connection.

Multiple goroutines may invoke methods on a PacketConn simultaneously.

### `type ParseError`

```go
type ParseError struct {
	// Type is the type of string that was expected, such as
	// "IP address", "CIDR address".
	Type string

	// Text is the malformed text string.
	Text string
}
```

A ParseError is the error type of literal network address parsers.

#### `ParseError.Error`

```go
func (e *ParseError) Error() string
```

#### `ParseError.Temporary`

```go
func (e *ParseError) Temporary() bool
```

#### `ParseError.Timeout`

```go
func (e *ParseError) Timeout() bool
```

### `type Resolver`

```go
type Resolver struct {
	// PreferGo controls whether Go's built-in DNS resolver is preferred
	// on platforms where it's available. It is equivalent to setting
	// GODEBUG=netdns=go, but scoped to just this resolver.
	PreferGo bool

	// StrictErrors controls the behavior of temporary errors
	// (including timeout, socket errors, and SERVFAIL) when using
	// Go's built-in resolver. For a query composed of multiple
	// sub-queries (such as an A+AAAA address lookup, or walking the
	// DNS search list), this option causes such errors to abort the
	// whole query instead of returning a partial result. This is
	// not enabled by default because it may affect compatibility
	// with resolvers that process AAAA queries incorrectly.
	StrictErrors bool

	// Dial optionally specifies an alternate dialer for use by
	// Go's built-in DNS resolver to make TCP and UDP connections
	// to DNS services. The host in the address parameter will
	// always be a literal IP address and not a host name, and the
	// port in the address parameter will be a literal port number
	// and not a service name.
	// If the Conn returned is also a PacketConn, sent and received DNS
	// messages must adhere to RFC 1035 section 4.2.1, "UDP usage".
	// Otherwise, DNS messages transmitted over Conn must adhere
	// to RFC 7766 section 5, "Transport Protocol Selection".
	// If nil, the default dialer is used.
	Dial func(ctx context.Context, network, address string) (Conn, error)

	// Has unexported fields.
}
```

A Resolver looks up names and numbers.

A nil *Resolver is equivalent to a zero Resolver.

#### `Resolver.LookupAddr`

```go
func (r *Resolver) LookupAddr(ctx context.Context, addr string) ([]string, error)
```

LookupAddr performs a reverse lookup for the given address, returning a list of names mapping to that address.

The returned names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

#### `Resolver.LookupCNAME`

```go
func (r *Resolver) LookupCNAME(ctx context.Context, host string) (string, error)
```

LookupCNAME returns the canonical name for the given host. Callers that do not care about the canonical name can call LookupHost or LookupIP directly; both take care of resolving the canonical name as part of the lookup.

A canonical name is the final name after following zero or more CNAME records. LookupCNAME does not return an error if host does not contain DNS "CNAME" records, as long as host resolves to address records.

The returned canonical name is validated to be a properly formatted presentation-format domain name.

#### `Resolver.LookupHost`

```go
func (r *Resolver) LookupHost(ctx context.Context, host string) (addrs []string, err error)
```

LookupHost looks up the given host using the local resolver. It returns a slice of that host's addresses.

#### `Resolver.LookupIP`

```go
func (r *Resolver) LookupIP(ctx context.Context, network, host string) ([]IP, error)
```

LookupIP looks up host for the given network using the local resolver. It returns a slice of that host's IP addresses of the type specified by network. network must be one of "ip", "ip4" or "ip6".

#### `Resolver.LookupIPAddr`

```go
func (r *Resolver) LookupIPAddr(ctx context.Context, host string) ([]IPAddr, error)
```

LookupIPAddr looks up host using the local resolver. It returns a slice of that host's IPv4 and IPv6 addresses.

#### `Resolver.LookupMX`

```go
func (r *Resolver) LookupMX(ctx context.Context, name string) ([]*MX, error)
```

LookupMX returns the DNS MX records for the given domain name sorted by preference.

The returned mail server names are validated to be properly formatted presentation-format domain names, or numeric IP addresses. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

#### `Resolver.LookupNS`

```go
func (r *Resolver) LookupNS(ctx context.Context, name string) ([]*NS, error)
```

LookupNS returns the DNS NS records for the given domain name.

The returned name server names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

#### `Resolver.LookupNetIP`

```go
func (r *Resolver) LookupNetIP(ctx context.Context, network, host string) ([]netip.Addr, error)
```

LookupNetIP looks up host using the local resolver. It returns a slice of that host's IP addresses of the type specified by network. The network must be one of "ip", "ip4" or "ip6".

#### `Resolver.LookupPort`

```go
func (r *Resolver) LookupPort(ctx context.Context, network, service string) (port int, err error)
```

LookupPort looks up the port for the given network and service.

The network must be one of "tcp", "tcp4", "tcp6", "udp", "udp4", "udp6" or "ip".

#### `Resolver.LookupSRV`

```go
func (r *Resolver) LookupSRV(ctx context.Context, service, proto, name string) (string, []*SRV, error)
```

LookupSRV tries to resolve an SRV query of the given service, protocol, and domain name. The proto is "tcp" or "udp". The returned records are sorted by priority and randomized by weight within a priority.

LookupSRV constructs the DNS name to look up following RFC 2782. That is, it looks up _service._proto.name. To accommodate services publishing SRV records under non-standard names, if both service and proto are empty strings, LookupSRV looks up name directly.

The returned cname is the owner name from the first SRV answer record, which is typically the constructed DNS name (_service._proto.name) but may differ if CNAME records redirect the query to another name.

The returned service names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

#### `Resolver.LookupTXT`

```go
func (r *Resolver) LookupTXT(ctx context.Context, name string) ([]string, error)
```

LookupTXT returns the DNS TXT records for the given domain name.

If a DNS TXT record holds multiple strings, they are concatenated as a single string.

### `type SRV`

```go
type SRV struct {
	Target   string
	Port     uint16
	Priority uint16
	Weight   uint16
}
```

An SRV represents a single DNS SRV record.

### `type TCPAddr`

```go
type TCPAddr struct {
	IP   IP
	Port int
	Zone string // IPv6 scoped addressing zone
}
```

TCPAddr represents the address of a TCP end point.

*构造与相关函数（包级，返回 `TCPAddr`）—— 共 1 个*

#### `TCPAddrFromAddrPort`

```go
func TCPAddrFromAddrPort(addr netip.AddrPort) *TCPAddr
```

TCPAddrFromAddrPort returns addr as a TCPAddr. If addr.IsValid() is false, then the returned TCPAddr will contain a nil IP field, indicating an address family-agnostic unspecified address.

#### `TCPAddr.AddrPort`

```go
func (a *TCPAddr) AddrPort() netip.AddrPort
```

AddrPort returns the TCPAddr a as a netip.AddrPort.

If a.Port does not fit in a uint16, it's silently truncated.

If a is nil, a zero value is returned.

#### `TCPAddr.Network`

```go
func (a *TCPAddr) Network() string
```

Network returns the address's network name, "tcp".

#### `TCPAddr.String`

```go
func (a *TCPAddr) String() string
```

### `type TCPConn`

```go
type TCPConn struct {
	// Has unexported fields.
}
```

TCPConn is an implementation of the Conn interface for TCP network connections.

#### `TCPConn.Close`

```go
func (c *TCPConn) Close() error
```

Close closes the connection.

#### `TCPConn.CloseRead`

```go
func (c *TCPConn) CloseRead() error
```

CloseRead shuts down the reading side of the TCP connection. Most callers should just use Close.

#### `TCPConn.CloseWrite`

```go
func (c *TCPConn) CloseWrite() error
```

CloseWrite shuts down the writing side of the TCP connection. Most callers should just use Close.

#### `TCPConn.File`

```go
func (c *TCPConn) File() (f *os.File, err error)
```

File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.

#### `TCPConn.LocalAddr`

```go
func (c *TCPConn) LocalAddr() Addr
```

LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.

#### `TCPConn.MultipathTCP`

```go
func (c *TCPConn) MultipathTCP() (bool, error)
```

MultipathTCP reports whether the ongoing connection is using MPTCP.

If Multipath TCP is not supported by the host, by the other peer or intentionally / accidentally filtered out by a device in between, a fallback to TCP will be done. This method does its best to check if MPTCP is still being used or not.

On Linux, more conditions are verified on kernels >= v5.16, improving the results.

#### `TCPConn.Read`

```go
func (c *TCPConn) Read(b []byte) (int, error)
```

Read implements the Conn Read method.

#### `TCPConn.ReadFrom`

```go
func (c *TCPConn) ReadFrom(r io.Reader) (int64, error)
```

ReadFrom implements the io.ReaderFrom ReadFrom method.

#### `TCPConn.RemoteAddr`

```go
func (c *TCPConn) RemoteAddr() Addr
```

RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.

#### `TCPConn.SetDeadline`

```go
func (c *TCPConn) SetDeadline(t time.Time) error
```

SetDeadline implements the Conn SetDeadline method.

#### `TCPConn.SetKeepAlive`

```go
func (c *TCPConn) SetKeepAlive(keepalive bool) error
```

SetKeepAlive sets whether the operating system should send keep-alive messages on the connection.

#### `TCPConn.SetKeepAliveConfig`

```go
func (c *TCPConn) SetKeepAliveConfig(config KeepAliveConfig) error
```

SetKeepAliveConfig configures keep-alive messages sent by the operating system.

#### `TCPConn.SetKeepAlivePeriod`

```go
func (c *TCPConn) SetKeepAlivePeriod(d time.Duration) error
```

SetKeepAlivePeriod sets the duration the connection needs to remain idle before TCP starts sending keepalive probes.

Note that calling this method on Windows prior to Windows 10 version 1709 will reset the KeepAliveInterval to the default system value, which is normally 1 second.

#### `TCPConn.SetLinger`

```go
func (c *TCPConn) SetLinger(sec int) error
```

SetLinger sets the behavior of Close on a connection which still has data waiting to be sent or to be acknowledged.

If sec < 0 (the default), the operating system finishes sending the data in the background.

If sec == 0, the operating system discards any unsent or unacknowledged data.

If sec > 0, the data is sent in the background as with sec < 0. On some operating systems including Linux, this may cause Close to block until all data has been sent or discarded. On some operating systems after sec seconds have elapsed any remaining unsent data may be discarded.

#### `TCPConn.SetNoDelay`

```go
func (c *TCPConn) SetNoDelay(noDelay bool) error
```

SetNoDelay controls whether the operating system should delay packet transmission in hopes of sending fewer packets (Nagle's algorithm). The default is true (no delay), meaning that data is sent as soon as possible after a Write.

#### `TCPConn.SetReadBuffer`

```go
func (c *TCPConn) SetReadBuffer(bytes int) error
```

SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.

#### `TCPConn.SetReadDeadline`

```go
func (c *TCPConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline implements the Conn SetReadDeadline method.

#### `TCPConn.SetWriteBuffer`

```go
func (c *TCPConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.

#### `TCPConn.SetWriteDeadline`

```go
func (c *TCPConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline implements the Conn SetWriteDeadline method.

#### `TCPConn.SyscallConn`

```go
func (c *TCPConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

#### `TCPConn.Write`

```go
func (c *TCPConn) Write(b []byte) (int, error)
```

Write implements the Conn Write method.

#### `TCPConn.WriteTo`

```go
func (c *TCPConn) WriteTo(w io.Writer) (int64, error)
```

WriteTo implements the io.WriterTo WriteTo method.

### `type TCPListener`

```go
type TCPListener struct {
	// Has unexported fields.
}
```

TCPListener is a TCP network listener. Clients should typically use variables of type Listener instead of assuming TCP.

#### `TCPListener.Accept`

```go
func (l *TCPListener) Accept() (Conn, error)
```

Accept implements the Accept method in the Listener interface; it waits for the next call and returns a generic Conn.

#### `TCPListener.AcceptTCP`

```go
func (l *TCPListener) AcceptTCP() (*TCPConn, error)
```

AcceptTCP accepts the next incoming call and returns the new connection.

#### `TCPListener.Addr`

```go
func (l *TCPListener) Addr() Addr
```

Addr returns the listener's network address, a *TCPAddr. The Addr returned is shared by all invocations of Addr, so do not modify it.

#### `TCPListener.Close`

```go
func (l *TCPListener) Close() error
```

Close stops listening on the TCP address. Already Accepted connections are not closed.

#### `TCPListener.File`

```go
func (l *TCPListener) File() (f *os.File, err error)
```

File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing l does not affect f, and closing f does not affect l.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.

#### `TCPListener.SetDeadline`

```go
func (l *TCPListener) SetDeadline(t time.Time) error
```

SetDeadline sets the deadline associated with the listener. A zero time value disables the deadline.

#### `TCPListener.SyscallConn`

```go
func (l *TCPListener) SyscallConn() (syscall.RawConn, error)
```

SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

The returned RawConn only supports calling Control. Read and Write return an error.

### `type UDPAddr`

```go
type UDPAddr struct {
	IP   IP
	Port int
	Zone string // IPv6 scoped addressing zone
}
```

UDPAddr represents the address of a UDP end point.

*构造与相关函数（包级，返回 `UDPAddr`）—— 共 1 个*

#### `UDPAddrFromAddrPort`

```go
func UDPAddrFromAddrPort(addr netip.AddrPort) *UDPAddr
```

UDPAddrFromAddrPort returns addr as a UDPAddr. If addr.IsValid() is false, then the returned UDPAddr will contain a nil IP field, indicating an address family-agnostic unspecified address.

#### `UDPAddr.AddrPort`

```go
func (a *UDPAddr) AddrPort() netip.AddrPort
```

AddrPort returns the UDPAddr a as a netip.AddrPort.

If a.Port does not fit in a uint16, it's silently truncated.

If a is nil, a zero value is returned.

#### `UDPAddr.Network`

```go
func (a *UDPAddr) Network() string
```

Network returns the address's network name, "udp".

#### `UDPAddr.String`

```go
func (a *UDPAddr) String() string
```

### `type UDPConn`

```go
type UDPConn struct {
	// Has unexported fields.
}
```

UDPConn is the implementation of the Conn and PacketConn interfaces for UDP network connections.

#### `UDPConn.Close`

```go
func (c *UDPConn) Close() error
```

Close closes the connection.

#### `UDPConn.File`

```go
func (c *UDPConn) File() (f *os.File, err error)
```

File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.

#### `UDPConn.LocalAddr`

```go
func (c *UDPConn) LocalAddr() Addr
```

LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.

#### `UDPConn.Read`

```go
func (c *UDPConn) Read(b []byte) (int, error)
```

Read implements the Conn Read method.

#### `UDPConn.ReadFrom`

```go
func (c *UDPConn) ReadFrom(b []byte) (int, Addr, error)
```

ReadFrom implements the PacketConn ReadFrom method.

#### `UDPConn.ReadFromUDP`

```go
func (c *UDPConn) ReadFromUDP(b []byte) (n int, addr *UDPAddr, err error)
```

ReadFromUDP acts like UDPConn.ReadFrom but returns a UDPAddr.

#### `UDPConn.ReadFromUDPAddrPort`

```go
func (c *UDPConn) ReadFromUDPAddrPort(b []byte) (n int, addr netip.AddrPort, err error)
```

ReadFromUDPAddrPort acts like ReadFrom but returns a netip.AddrPort.

If c is bound to an unspecified address, the returned netip.AddrPort's address might be an IPv4-mapped IPv6 address. Use netip.Addr.Unmap to get the address without the IPv6 prefix.

#### `UDPConn.ReadMsgUDP`

```go
func (c *UDPConn) ReadMsgUDP(b, oob []byte) (n, oobn, flags int, addr *UDPAddr, err error)
```

ReadMsgUDP reads a message from c, copying the payload into b and the associated out-of-band data into oob. It returns the number of bytes copied into b, the number of bytes copied into oob, the flags that were set on the message and the source address of the message.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.

#### `UDPConn.ReadMsgUDPAddrPort`

```go
func (c *UDPConn) ReadMsgUDPAddrPort(b, oob []byte) (n, oobn, flags int, addr netip.AddrPort, err error)
```

ReadMsgUDPAddrPort is like UDPConn.ReadMsgUDP but returns an netip.AddrPort instead of a UDPAddr.

#### `UDPConn.RemoteAddr`

```go
func (c *UDPConn) RemoteAddr() Addr
```

RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.

#### `UDPConn.SetDeadline`

```go
func (c *UDPConn) SetDeadline(t time.Time) error
```

SetDeadline implements the Conn SetDeadline method.

#### `UDPConn.SetReadBuffer`

```go
func (c *UDPConn) SetReadBuffer(bytes int) error
```

SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.

#### `UDPConn.SetReadDeadline`

```go
func (c *UDPConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline implements the Conn SetReadDeadline method.

#### `UDPConn.SetWriteBuffer`

```go
func (c *UDPConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.

#### `UDPConn.SetWriteDeadline`

```go
func (c *UDPConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline implements the Conn SetWriteDeadline method.

#### `UDPConn.SyscallConn`

```go
func (c *UDPConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

#### `UDPConn.Write`

```go
func (c *UDPConn) Write(b []byte) (int, error)
```

Write implements the Conn Write method.

#### `UDPConn.WriteMsgUDP`

```go
func (c *UDPConn) WriteMsgUDP(b, oob []byte, addr *UDPAddr) (n, oobn int, err error)
```

WriteMsgUDP writes a message to addr via c if c isn't connected, or to c's remote address if c is connected (in which case addr must be nil). The payload is copied from b and the associated out-of-band data is copied from oob. It returns the number of payload and out-of-band bytes written.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.

#### `UDPConn.WriteMsgUDPAddrPort`

```go
func (c *UDPConn) WriteMsgUDPAddrPort(b, oob []byte, addr netip.AddrPort) (n, oobn int, err error)
```

WriteMsgUDPAddrPort is like UDPConn.WriteMsgUDP but takes a netip.AddrPort instead of a UDPAddr.

#### `UDPConn.WriteTo`

```go
func (c *UDPConn) WriteTo(b []byte, addr Addr) (int, error)
```

WriteTo implements the PacketConn WriteTo method.

#### `UDPConn.WriteToUDP`

```go
func (c *UDPConn) WriteToUDP(b []byte, addr *UDPAddr) (int, error)
```

WriteToUDP acts like UDPConn.WriteTo but takes a UDPAddr.

#### `UDPConn.WriteToUDPAddrPort`

```go
func (c *UDPConn) WriteToUDPAddrPort(b []byte, addr netip.AddrPort) (int, error)
```

WriteToUDPAddrPort acts like UDPConn.WriteTo but takes a netip.AddrPort.

### `type UnixAddr`

```go
type UnixAddr struct {
	Name string
	Net  string
}
```

UnixAddr represents the address of a Unix domain socket end point.

On Linux, a Name beginning with "@" denotes an abstract socket address: the "@" is translated to a NUL byte when the address is passed to the kernel, placing the socket in the abstract namespace rather than the filesystem. Abstract sockets are a Linux-specific feature; on other platforms, a Name beginning with "@" is treated as a literal filesystem path.

#### `UnixAddr.Network`

```go
func (a *UnixAddr) Network() string
```

Network returns the address's network name, "unix", "unixgram" or "unixpacket".

#### `UnixAddr.String`

```go
func (a *UnixAddr) String() string
```

### `type UnixConn`

```go
type UnixConn struct {
	// Has unexported fields.
}
```

UnixConn is an implementation of the Conn interface for connections to Unix domain sockets.

#### `UnixConn.Close`

```go
func (c *UnixConn) Close() error
```

Close closes the connection.

#### `UnixConn.CloseRead`

```go
func (c *UnixConn) CloseRead() error
```

CloseRead shuts down the reading side of the Unix domain connection. Most callers should just use UnixConn.Close.

#### `UnixConn.CloseWrite`

```go
func (c *UnixConn) CloseWrite() error
```

CloseWrite shuts down the writing side of the Unix domain connection. Most callers should just use UnixConn.Close.

#### `UnixConn.File`

```go
func (c *UnixConn) File() (f *os.File, err error)
```

File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.

#### `UnixConn.LocalAddr`

```go
func (c *UnixConn) LocalAddr() Addr
```

LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.

#### `UnixConn.Read`

```go
func (c *UnixConn) Read(b []byte) (int, error)
```

Read implements the Conn Read method.

#### `UnixConn.ReadFrom`

```go
func (c *UnixConn) ReadFrom(b []byte) (int, Addr, error)
```

ReadFrom implements the PacketConn.ReadFrom method.

#### `UnixConn.ReadFromUnix`

```go
func (c *UnixConn) ReadFromUnix(b []byte) (int, *UnixAddr, error)
```

ReadFromUnix acts like UnixConn.ReadFrom but returns a UnixAddr.

#### `UnixConn.ReadMsgUnix`

```go
func (c *UnixConn) ReadMsgUnix(b, oob []byte) (n, oobn, flags int, addr *UnixAddr, err error)
```

ReadMsgUnix reads a message from c, copying the payload into b and the associated out-of-band data into oob. It returns the number of bytes copied into b, the number of bytes copied into oob, the flags that were set on the message and the source address of the message.

Note that if len(b) == 0 and len(oob) > 0, this function will still read (and discard) 1 byte from the connection.

#### `UnixConn.RemoteAddr`

```go
func (c *UnixConn) RemoteAddr() Addr
```

RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.

#### `UnixConn.SetDeadline`

```go
func (c *UnixConn) SetDeadline(t time.Time) error
```

SetDeadline implements the Conn SetDeadline method.

#### `UnixConn.SetReadBuffer`

```go
func (c *UnixConn) SetReadBuffer(bytes int) error
```

SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.

#### `UnixConn.SetReadDeadline`

```go
func (c *UnixConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline implements the Conn SetReadDeadline method.

#### `UnixConn.SetWriteBuffer`

```go
func (c *UnixConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.

#### `UnixConn.SetWriteDeadline`

```go
func (c *UnixConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline implements the Conn SetWriteDeadline method.

#### `UnixConn.SyscallConn`

```go
func (c *UnixConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

#### `UnixConn.Write`

```go
func (c *UnixConn) Write(b []byte) (int, error)
```

Write implements the Conn Write method.

#### `UnixConn.WriteMsgUnix`

```go
func (c *UnixConn) WriteMsgUnix(b, oob []byte, addr *UnixAddr) (n, oobn int, err error)
```

WriteMsgUnix writes a message to addr via c, copying the payload from b and the associated out-of-band data from oob. It returns the number of payload and out-of-band bytes written.

Note that if len(b) == 0 and len(oob) > 0, this function will still write 1 byte to the connection.

#### `UnixConn.WriteTo`

```go
func (c *UnixConn) WriteTo(b []byte, addr Addr) (int, error)
```

WriteTo implements the PacketConn.WriteTo method.

#### `UnixConn.WriteToUnix`

```go
func (c *UnixConn) WriteToUnix(b []byte, addr *UnixAddr) (int, error)
```

WriteToUnix acts like UnixConn.WriteTo but takes a UnixAddr.

### `type UnixListener`

```go
type UnixListener struct {
	// Has unexported fields.
}
```

UnixListener is a Unix domain socket listener. Clients should typically use variables of type Listener instead of assuming Unix domain sockets.

#### `UnixListener.Accept`

```go
func (l *UnixListener) Accept() (Conn, error)
```

Accept implements the Accept method in the Listener interface. Returned connections will be of type *UnixConn.

#### `UnixListener.AcceptUnix`

```go
func (l *UnixListener) AcceptUnix() (*UnixConn, error)
```

AcceptUnix accepts the next incoming call and returns the new connection.

#### `UnixListener.Addr`

```go
func (l *UnixListener) Addr() Addr
```

Addr returns the listener's network address. The Addr returned is shared by all invocations of Addr, so do not modify it.

#### `UnixListener.Close`

```go
func (l *UnixListener) Close() error
```

Close stops listening on the Unix address. Already accepted connections are not closed.

#### `UnixListener.File`

```go
func (l *UnixListener) File() (f *os.File, err error)
```

File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing l does not affect f, and closing f does not affect l.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.

#### `UnixListener.SetDeadline`

```go
func (l *UnixListener) SetDeadline(t time.Time) error
```

SetDeadline sets the deadline associated with the listener. A zero time value disables the deadline.

#### `UnixListener.SetUnlinkOnClose`

```go
func (l *UnixListener) SetUnlinkOnClose(unlink bool)
```

SetUnlinkOnClose sets whether the underlying socket file should be removed from the file system when the listener is closed.

The default behavior is to unlink the socket file only when package net created it. That is, when the listener and the underlying socket file were created by a call to Listen or ListenUnix, then by default closing the listener will remove the socket file. but if the listener was created by a call to FileListener to use an already existing socket file, then by default closing the listener will not remove the socket file.

#### `UnixListener.SyscallConn`

```go
func (l *UnixListener) SyscallConn() (syscall.RawConn, error)
```

SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

The returned syscall.RawConn only supports calling Control. Read and Write return an error.

### `type UnknownNetworkError`

```go
type UnknownNetworkError string
```

#### `UnknownNetworkError.Error`

```go
func (e UnknownNetworkError) Error() string
```

#### `UnknownNetworkError.Temporary`

```go
func (e UnknownNetworkError) Temporary() bool
```

#### `UnknownNetworkError.Timeout`

```go
func (e UnknownNetworkError) Timeout() bool
```

---

## 七、官方示例

共 23 个示例，其中 19 个带 `// Output:` 注释会被 `go test` 实际执行并比对输出，其余只参与编译。

### 示例

*按源码出现顺序。　共 23 例*

#### `Listener`

```go
func ExampleListener() {
	// Listen on TCP port 2000 on all available unicast and
	// anycast IP addresses of the local system.
	l, err := net.Listen("tcp", ":2000")
	if err != nil {
		log.Fatal(err)
	}
	defer l.Close()
	for {
		// Wait for a connection.
		conn, err := l.Accept()
		if err != nil {
			log.Fatal(err)
		}
		// Handle the connection in a new goroutine.
		// The loop then returns to accepting, so that
		// multiple connections may be served concurrently.
		go func(c net.Conn) {
			// Echo all incoming data.
			io.Copy(c, c)
			// Shut down the connection.
			c.Close()
		}(conn)
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `Dialer`

```go
func ExampleDialer() {
	var d net.Dialer
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()

	conn, err := d.DialContext(ctx, "tcp", "localhost:12345")
	if err != nil {
		log.Fatalf("Failed to dial: %v", err)
	}
	defer conn.Close()

	if _, err := conn.Write([]byte("Hello, World!")); err != nil {
		log.Fatal(err)
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `Dialer (Unix)`

```go
func ExampleDialer_unix() {
	// DialUnix does not take a context.Context parameter. This example shows
	// how to dial a Unix socket with a Context. Note that the Context only
	// applies to the dial operation; it does not apply to the connection once
	// it has been established.
	var d net.Dialer
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()

	d.LocalAddr = nil // if you have a local addr, add it here
	raddr := net.UnixAddr{Name: "/path/to/unix.sock", Net: "unix"}
	conn, err := d.DialContext(ctx, "unix", raddr.String())
	if err != nil {
		log.Fatalf("Failed to dial: %v", err)
	}
	defer conn.Close()
	if _, err := conn.Write([]byte("Hello, socket!")); err != nil {
		log.Fatal(err)
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `IPv4`

```go
func ExampleIPv4() {
	fmt.Println(net.IPv4(8, 8, 8, 8))
```

**输出**

```text
8.8.8.8
```

#### `ParseCIDR`

```go
func ExampleParseCIDR() {
	ipv4Addr, ipv4Net, err := net.ParseCIDR("192.0.2.1/24")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(ipv4Addr)
	fmt.Println(ipv4Net)

	ipv6Addr, ipv6Net, err := net.ParseCIDR("2001:db8:a0b:12f0::1/32")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(ipv6Addr)
	fmt.Println(ipv6Net)
```

**输出**

```text
192.0.2.1
192.0.2.0/24
2001:db8:a0b:12f0::1
2001:db8::/32
```

#### `ParseIP`

```go
func ExampleParseIP() {
	fmt.Println(net.ParseIP("192.0.2.1"))
	fmt.Println(net.ParseIP("2001:db8::68"))
	fmt.Println(net.ParseIP("192.0.2"))
```

**输出**

```text
192.0.2.1
2001:db8::68
<nil>
```

#### `IP.DefaultMask`

```go
func ExampleIP_DefaultMask() {
	ip := net.ParseIP("192.0.2.1")
	fmt.Println(ip.DefaultMask())
```

**输出**

```text
ffffff00
```

#### `IP.Equal`

```go
func ExampleIP_Equal() {
	ipv4DNS := net.ParseIP("8.8.8.8")
	ipv4Lo := net.ParseIP("127.0.0.1")
	ipv6DNS := net.ParseIP("0:0:0:0:0:FFFF:0808:0808")

	fmt.Println(ipv4DNS.Equal(ipv4DNS))
	fmt.Println(ipv4DNS.Equal(ipv4Lo))
	fmt.Println(ipv4DNS.Equal(ipv6DNS))
```

**输出**

```text
true
false
true
```

#### `IP.IsGlobalUnicast`

```go
func ExampleIP_IsGlobalUnicast() {
	ipv6Global := net.ParseIP("2000::")
	ipv6UniqLocal := net.ParseIP("2000::")
	ipv6Multi := net.ParseIP("FF00::")

	ipv4Private := net.ParseIP("10.255.0.0")
	ipv4Public := net.ParseIP("8.8.8.8")
	ipv4Broadcast := net.ParseIP("255.255.255.255")

	fmt.Println(ipv6Global.IsGlobalUnicast())
	fmt.Println(ipv6UniqLocal.IsGlobalUnicast())
	fmt.Println(ipv6Multi.IsGlobalUnicast())

	fmt.Println(ipv4Private.IsGlobalUnicast())
	fmt.Println(ipv4Public.IsGlobalUnicast())
	fmt.Println(ipv4Broadcast.IsGlobalUnicast())
```

**输出**

```text
true
true
false
true
true
false
```

#### `IP.IsInterfaceLocalMulticast`

```go
func ExampleIP_IsInterfaceLocalMulticast() {
	ipv6InterfaceLocalMulti := net.ParseIP("ff01::1")
	ipv6Global := net.ParseIP("2000::")
	ipv4 := net.ParseIP("255.0.0.0")

	fmt.Println(ipv6InterfaceLocalMulti.IsInterfaceLocalMulticast())
	fmt.Println(ipv6Global.IsInterfaceLocalMulticast())
	fmt.Println(ipv4.IsInterfaceLocalMulticast())
```

**输出**

```text
true
false
false
```

#### `IP.IsLinkLocalMulticast`

```go
func ExampleIP_IsLinkLocalMulticast() {
	ipv6LinkLocalMulti := net.ParseIP("ff02::2")
	ipv6LinkLocalUni := net.ParseIP("fe80::")
	ipv4LinkLocalMulti := net.ParseIP("224.0.0.0")
	ipv4LinkLocalUni := net.ParseIP("169.254.0.0")

	fmt.Println(ipv6LinkLocalMulti.IsLinkLocalMulticast())
	fmt.Println(ipv6LinkLocalUni.IsLinkLocalMulticast())
	fmt.Println(ipv4LinkLocalMulti.IsLinkLocalMulticast())
	fmt.Println(ipv4LinkLocalUni.IsLinkLocalMulticast())
```

**输出**

```text
true
false
true
false
```

#### `IP.IsLinkLocalUnicast`

```go
func ExampleIP_IsLinkLocalUnicast() {
	ipv6LinkLocalUni := net.ParseIP("fe80::")
	ipv6Global := net.ParseIP("2000::")
	ipv4LinkLocalUni := net.ParseIP("169.254.0.0")
	ipv4LinkLocalMulti := net.ParseIP("224.0.0.0")

	fmt.Println(ipv6LinkLocalUni.IsLinkLocalUnicast())
	fmt.Println(ipv6Global.IsLinkLocalUnicast())
	fmt.Println(ipv4LinkLocalUni.IsLinkLocalUnicast())
	fmt.Println(ipv4LinkLocalMulti.IsLinkLocalUnicast())
```

**输出**

```text
true
false
true
false
```

#### `IP.IsLoopback`

```go
func ExampleIP_IsLoopback() {
	ipv6Lo := net.ParseIP("::1")
	ipv6 := net.ParseIP("ff02::1")
	ipv4Lo := net.ParseIP("127.0.0.0")
	ipv4 := net.ParseIP("128.0.0.0")

	fmt.Println(ipv6Lo.IsLoopback())
	fmt.Println(ipv6.IsLoopback())
	fmt.Println(ipv4Lo.IsLoopback())
	fmt.Println(ipv4.IsLoopback())
```

**输出**

```text
true
false
true
false
```

#### `IP.IsMulticast`

```go
func ExampleIP_IsMulticast() {
	ipv6Multi := net.ParseIP("FF00::")
	ipv6LinkLocalMulti := net.ParseIP("ff02::1")
	ipv6Lo := net.ParseIP("::1")
	ipv4Multi := net.ParseIP("239.0.0.0")
	ipv4LinkLocalMulti := net.ParseIP("224.0.0.0")
	ipv4Lo := net.ParseIP("127.0.0.0")

	fmt.Println(ipv6Multi.IsMulticast())
	fmt.Println(ipv6LinkLocalMulti.IsMulticast())
	fmt.Println(ipv6Lo.IsMulticast())
	fmt.Println(ipv4Multi.IsMulticast())
	fmt.Println(ipv4LinkLocalMulti.IsMulticast())
	fmt.Println(ipv4Lo.IsMulticast())
```

**输出**

```text
true
true
false
true
true
false
```

#### `IP.IsPrivate`

```go
func ExampleIP_IsPrivate() {
	ipv6Private := net.ParseIP("fc00::")
	ipv6Public := net.ParseIP("fe00::")
	ipv4Private := net.ParseIP("10.255.0.0")
	ipv4Public := net.ParseIP("11.0.0.0")

	fmt.Println(ipv6Private.IsPrivate())
	fmt.Println(ipv6Public.IsPrivate())
	fmt.Println(ipv4Private.IsPrivate())
	fmt.Println(ipv4Public.IsPrivate())
```

**输出**

```text
true
false
true
false
```

#### `IP.IsUnspecified`

```go
func ExampleIP_IsUnspecified() {
	ipv6Unspecified := net.ParseIP("::")
	ipv6Specified := net.ParseIP("fe00::")
	ipv4Unspecified := net.ParseIP("0.0.0.0")
	ipv4Specified := net.ParseIP("8.8.8.8")

	fmt.Println(ipv6Unspecified.IsUnspecified())
	fmt.Println(ipv6Specified.IsUnspecified())
	fmt.Println(ipv4Unspecified.IsUnspecified())
	fmt.Println(ipv4Specified.IsUnspecified())
```

**输出**

```text
true
false
true
false
```

#### `IP.Mask`

```go
func ExampleIP_Mask() {
	ipv4Addr := net.ParseIP("192.0.2.1")
	// This mask corresponds to a /24 subnet for IPv4.
	ipv4Mask := net.CIDRMask(24, 32)
	fmt.Println(ipv4Addr.Mask(ipv4Mask))

	ipv6Addr := net.ParseIP("2001:db8:a0b:12f0::1")
	// This mask corresponds to a /32 subnet for IPv6.
	ipv6Mask := net.CIDRMask(32, 128)
	fmt.Println(ipv6Addr.Mask(ipv6Mask))
```

**输出**

```text
192.0.2.0
2001:db8::
```

#### `IP.String`

```go
func ExampleIP_String() {
	ipv6 := net.IP{0xfc, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}
	ipv4 := net.IPv4(10, 255, 0, 0)

	fmt.Println(ipv6.String())
	fmt.Println(ipv4.String())
```

**输出**

```text
fc00::
10.255.0.0
```

#### `IP.To16`

```go
func ExampleIP_To16() {
	ipv6 := net.IP{0xfc, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}
	ipv4 := net.IPv4(10, 255, 0, 0)

	fmt.Println(ipv6.To16())
	fmt.Println(ipv4.To16())
```

**输出**

```text
fc00::
10.255.0.0
```

#### `IP.To4`

```go
func ExampleIP_To4() {
	ipv6 := net.IP{0xfc, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}
	ipv4 := net.IPv4(10, 255, 0, 0)

	fmt.Println(ipv6.To4())
	fmt.Println(ipv4.To4())
```

**输出**

```text
<nil>
10.255.0.0
```

#### `CIDRMask`

```go
func ExampleCIDRMask() {
	// This mask corresponds to a /31 subnet for IPv4.
	fmt.Println(net.CIDRMask(31, 32))

	// This mask corresponds to a /64 subnet for IPv6.
	fmt.Println(net.CIDRMask(64, 128))
```

**输出**

```text
fffffffe
ffffffffffffffff0000000000000000
```

#### `IPv4Mask`

```go
func ExampleIPv4Mask() {
	fmt.Println(net.IPv4Mask(255, 255, 255, 0))
```

**输出**

```text
ffffff00
```

#### `UDPConn.WriteTo`

```go
func ExampleUDPConn_WriteTo() {
	// Unlike Dial, ListenPacket creates a connection without any
	// association with peers.
	conn, err := net.ListenPacket("udp", ":0")
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()

	dst, err := net.ResolveUDPAddr("udp", "192.0.2.1:2000")
	if err != nil {
		log.Fatal(err)
	}

	// The connection can write data to the desired address.
	_, err = conn.WriteTo([]byte("data"), dst)
	if err != nil {
		log.Fatal(err)
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

---

## 附：BUG 说明

On JS, the FileConn, FileListener and FilePacketConn functions are not implemented.

On JS, methods and functions related to Interface are not implemented.

On AIX, DragonFly BSD, NetBSD, OpenBSD, Plan 9 and Solaris, the MulticastAddrs method of Interface is not implemented.

On every POSIX platform, reads from the "ip4" network using the ReadFrom or ReadFromIP method might not return a complete IPv4 packet, including its header, even if there is space available. This can occur even in cases where Read or ReadMsgIP could return a complete packet. For this reason, it is recommended that you do not use these methods if it is important to receive a full packet.

The Go 1 compatibility guidelines make it impossible for us to change the behavior of these methods; use Read or ReadMsgIP instead.

On JS and Plan 9, methods and functions related to IPConn are not implemented.

On DragonFly BSD and OpenBSD, listening on the "tcp" and "udp" networks does not listen for both IPv4 and IPv6 connections. This is due to the fact that IPv4 traffic will not be routed to an IPv6 socket - two separate sockets are required if both address families are to be supported. See inet6(4) for details.

On Windows, the Write method of syscall.RawConn does not integrate with the runtime's network poller. It cannot wait for the connection to become writeable, and does not respect deadlines. If the user-provided callback returns false, the Write method will fail immediately.

On JS and Plan 9, the Control, Read and Write methods of syscall.RawConn are not implemented.

On JS, the File method of TCPConn and TCPListener is not implemented.

On Plan 9, the ReadMsgUDP and WriteMsgUDP methods of UDPConn are not implemented.

On JS, methods and functions related to UDPConn are not implemented.

On JS, WASIP1 and Plan 9, methods and functions related to UnixConn and UnixListener are not implemented.

On Windows, methods and functions related to UnixConn and UnixListener don't work for "unixgram" and "unixpacket".

---

## 附：源文件与子目录

- **包定位**：`package net`（源码目录 `$(go env GOROOT)/src/net`）
- **示例源文件**：`example_test.go`（23 个示例）
- **本机 Go 版本**：go1.27.1 windows/amd64
