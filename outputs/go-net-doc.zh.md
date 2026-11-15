# Go `net` 包文档（中文）

> **页面依据**：[pkg.go.dev/net@go1.27.1](https://pkg.go.dev/net@go1.27.1)　·　**内容源**：本机 `go doc -all net`（go1.27.1 windows/amd64）与源码示例
> 示例真源：`$(go env GOROOT)/src/net`　·　示例数：**23**（19 个数带 `Output` 会被 `go test` 实测）　·　导出日期：2026-10-02
> **正文语言**：说明文字为 `go doc` **英文原文的中译**（覆盖 422/422 段正文）；英文原文逐条保留在同名 `.json`（字段 `doc`，译文位于 `docZh`），可逐段对照。译文层以「指针 + 英文前缀守卫」比对，原文变动会硬报错，不会静默张冠李戴。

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

net 包提供了一套可移植的网络 I/O 接口，涵盖 TCP/IP、UDP、域名解析与 Unix 域套接字。

尽管本包提供了对底层网络原语的访问，但多数客户端只需要 Dial、Listen、Accept 这几个函数以及配套的 Conn、Listener 接口所提供的基础能力。crypto/tls 包使用的正是同一套接口，以及与之类似的 Dial、Listen 函数。

Dial 函数用于连接服务器：

    conn, err := net.Dial("tcp", "golang.org:80")
    if err != nil {
    	// handle error
    }
    fmt.Fprintf(conn, "GET / HTTP/1.0\r\n\r\n")
    status, err := bufio.NewReader(conn).ReadString('\n')
    // ...

Listen 函数用于创建服务器：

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

### 名称解析

域名解析的方式随操作系统而异 —— 无论你是靠 Dial 这类函数间接解析，还是靠 LookupHost、LookupAddr 这类函数直接解析。

在 Unix 系统上，解析器解析名称时有两种选择：一是纯 Go 解析器，它把 DNS 请求直接发给 /etc/resolv.conf 中列出的服务器；二是基于 cgo 的解析器，它调用 getaddrinfo、getnameinfo 之类的 C 库例程。

在 Unix 上，纯 Go 解析器优先于 cgo 解析器，因为一个被阻塞的 DNS 请求只占住一个 goroutine，而被阻塞的 C 调用会占住一个操作系统线程。当 cgo 可用时，下列多种情况会改用基于 cgo 的解析器：系统不允许程序直接发起 DNS 请求（OS X）；存在 LOCALDOMAIN 环境变量（即使为空）；RES_OPTIONS 或 HOSTALIASES 环境变量非空；ASR_CONFIG 环境变量非空（仅 OpenBSD）；以及 /etc/resolv.conf 或 /etc/nsswitch.conf 指定使用了 Go 解析器未实现的特性。

在所有系统上（Plan 9 除外），当使用 cgo 解析器时，本包会施加一个并发 cgo 查询上限，以免系统线程被耗尽。目前该上限是 500 个并发查询。

把 GODEBUG 环境变量（见 runtime 包）的 netdns 值设为 go 或 cgo 可以推翻这一选择，例如：

    export GODEBUG=netdns=go    # force pure Go resolver
    export GODEBUG=netdns=cgo   # force native resolver (cgo, win32)

也可以在构建 Go 源码树时用 netgo 或 netcgo 构建标签强制选定。netgo 构建标签会彻底禁用原生（CGO）解析器，也就是说只能用 Go 解析器。用 netcgo 构建标签时，原生解析器与纯 Go 解析器都会被编进二进制，但优先使用原生（CGO）解析器；在 netcgo 下仍可在运行时用 GODEBUG=netdns=go 强制走 Go 解析器。

netdns 设为数字（如 GODEBUG=netdns=1）会让解析器打印其决策过程的调试信息。若想既强制某个解析器又打印调试信息，就用加号把两个设置连起来，例如 GODEBUG=netdns=go+1。

Go 解析器会在 DNS 请求中附带一个 EDNS0 扩展头，以表明愿意接受更大的 DNS 报文。据反映，某些调制解调器和路由器自带的 DNS 服务器会因此偶发失败。设置 GODEBUG=netedns0=0 可以禁用该扩展头。

在 macOS 上，如果用到 net 包的 Go 代码是以 -buildmode=c-archive 构建的，那么把生成的归档链接进 C 程序时，链接 C 代码需要传入 -lresolv。

在 Plan 9 上，解析器总是访问 /net/cs 与 /net/dns。

在 Windows 上，Go 1.18.x 及更早版本中的解析器总是使用 C 库函数，如 GetAddrInfo 和 DnsQuery。

<details><summary>英文原文</summary>

```text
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

# Name Resolution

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
```

</details>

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

IP 地址长度（字节）。

<details><summary>英文原文</summary>

```text
IP address lengths (bytes).
```

</details>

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

众所周知的 IPv4 地址

<details><summary>英文原文</summary>

```text
Well-known IPv4 addresses
```

</details>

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

众所周知的 IPv6 地址

<details><summary>英文原文</summary>

```text
Well-known IPv6 addresses
```

</details>

### `var (`

```go
var (
	ErrWriteToConnected = errors.New("use of WriteTo with pre-connected connection")
)
```

OpError 中包含的各种错误。

<details><summary>英文原文</summary>

```text
Various errors contained in OpError.
```

</details>

### `DefaultResolver`

```go
var DefaultResolver = &Resolver{}
```

DefaultResolver 是包级 Lookup 函数、以及未指定 Resolver 的 Dialer 所使用的解析器。

<details><summary>英文原文</summary>

```text
DefaultResolver is the resolver used by the package-level Lookup functions and by Dialers without a specified Resolver.
```

</details>

### `ErrClosed`

```go
var ErrClosed error = errClosed
```

ErrClosed 是在一条已经关闭、或在 I/O 完成前被别的 goroutine 关闭的网络连接上发起 I/O 调用时返回的错误。它可能被包裹在别的错误里，通常应当用 errors.Is(err, net.ErrClosed) 来检测。

<details><summary>英文原文</summary>

```text
ErrClosed is the error returned by an I/O call on a network connection that has already been closed, or that is closed by another goroutine before the I/O is completed. This may be wrapped in another error, and should normally be tested using errors.Is(err, net.ErrClosed).
```

</details>

---

## 五、包级函数

### `Dial`

```go
func Dial(network, address string) (Conn, error)
```

Dial 连接到命名网络上的地址。

已知的网络有 "tcp"、"tcp4"（仅 IPv4）、"tcp6"（仅 IPv6）、"udp"、"udp4"（仅 IPv4）、"udp6"（仅 IPv6）、"ip"、"ip4"（仅 IPv4）、"ip6"（仅 IPv6）、"unix"、"unixgram" 和 "unixpacket"。

对于 TCP 和 UDP 网络，地址的形式为 "host:port"。host 必须是字面量 IP 地址，或可解析为 IP 地址的主机名。port 必须是字面量端口号或服务名。若 host 是字面量 IPv6 地址，必须用方括号括起来，如 "[2001:db8::1]:80" 或 "[fe80::1%zone]:80"。zone 指定 RFC 4007 中定义的字面量 IPv6 地址的作用域。函数 JoinHostPort 和 SplitHostPort 操作这种形式的主机与端口对。使用 TCP 时，若 host 解析出多个 IP 地址，Dial 会按顺序尝试每个 IP 地址，直到有一个成功为止。

示例：

    Dial("tcp", "golang.org:http")
    Dial("tcp", "192.0.2.1:http")
    Dial("tcp", "198.51.100.1:80")
    Dial("udp", "[2001:db8::1]:domain")
    Dial("udp", "[fe80::1%lo0]:53")
    Dial("tcp", ":80")

对于 IP 网络，network 必须是 "ip"、"ip4" 或 "ip6" 后跟冒号以及字面量协议号或协议名，且地址的形式为 "host"。host 必须是字面量 IP 地址或带 zone 的字面量 IPv6 地址。操作系统对诸如 "0" 或 "255" 这类非众所周知协议号的行为取决于各个操作系统。

示例：

    Dial("ip4:1", "192.0.2.1")
    Dial("ip6:ipv6-icmp", "2001:db8::1")
    Dial("ip6:58", "fe80::1%lo0")

对于 TCP、UDP 和 IP 网络，若 host 为空或是字面量未指定 IP 地址，例如 TCP 和 UDP 的 ":80"、"0.0.0.0:80" 或 "[::]:80"，IP 的 ""、"0.0.0.0" 或 "::"，则假定为本地系统。

对于 Unix 网络，地址必须是文件系统路径。

<details><summary>英文原文</summary>

```text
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
```

</details>

### `DialIP`

```go
func DialIP(network string, laddr, raddr *IPAddr) (*IPConn, error)
```

DialIP 对 IP 网络的作用类似于 Dial。

network 必须是 IP 网络名；详见 func Dial。

若 laddr 为 nil，会自动选择一个本地地址。若 raddr 的 IP 字段为 nil 或未指定 IP 地址，则假定为本地系统。

<details><summary>英文原文</summary>

```text
DialIP acts like Dial for IP networks.

The network must be an IP network name; see func Dial for details.

If laddr is nil, a local address is automatically chosen. If the IP field of raddr is nil or an unspecified IP address, the local system is assumed.
```

</details>

### `DialTCP`

```go
func DialTCP(network string, laddr, raddr *TCPAddr) (*TCPConn, error)
```

DialTCP 对 TCP 网络的作用类似于 Dial。

network 必须是 TCP 网络名；详见 func Dial。

若 laddr 为 nil，会自动选择一个本地地址。若 raddr 的 IP 字段为 nil 或未指定 IP 地址，则假定为本地系统。

<details><summary>英文原文</summary>

```text
DialTCP acts like Dial for TCP networks.

The network must be a TCP network name; see func Dial for details.

If laddr is nil, a local address is automatically chosen. If the IP field of raddr is nil or an unspecified IP address, the local system is assumed.
```

</details>

### `DialTimeout`

```go
func DialTimeout(network, address string, timeout time.Duration) (Conn, error)
```

DialTimeout 的作用类似于 Dial，但接受一个超时。

该超时包括名称解析（若需要）。使用 TCP 时，若 address 参数中的 host 解析出多个 IP 地址，超时会分摊到每次连续的拨号上，使每次拨号都获得用于连接的时间中适当的一份。

network 和 address 参数的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
DialTimeout acts like Dial but takes a timeout.

The timeout includes name resolution, if required. When using TCP, and the host in the address parameter resolves to multiple IP addresses, the timeout is spread over each consecutive dial, such that each is given an appropriate fraction of the time to connect.

See func Dial for a description of the network and address parameters.
```

</details>

### `DialUDP`

```go
func DialUDP(network string, laddr, raddr *UDPAddr) (*UDPConn, error)
```

DialUDP 对 UDP 网络的作用类似于 Dial。

network 必须是 UDP 网络名；详见 func Dial。

若 laddr 为 nil，会自动选择一个本地地址。若 raddr 的 IP 字段为 nil 或未指定 IP 地址，则假定为本地系统。

<details><summary>英文原文</summary>

```text
DialUDP acts like Dial for UDP networks.

The network must be a UDP network name; see func Dial for details.

If laddr is nil, a local address is automatically chosen. If the IP field of raddr is nil or an unspecified IP address, the local system is assumed.
```

</details>

### `DialUnix`

```go
func DialUnix(network string, laddr, raddr *UnixAddr) (*UnixConn, error)
```

DialUnix 对 Unix 网络的作用类似于 Dial。

network 必须是 Unix 网络名；详见 func Dial。

若 laddr 非 nil，则将其用作该连接的本地地址。

<details><summary>英文原文</summary>

```text
DialUnix acts like Dial for Unix networks.

The network must be a Unix network name; see func Dial for details.

If laddr is non-nil, it is used as the local address for the connection.
```

</details>

### `FileConn`

```go
func FileConn(f *os.File) (c Conn, err error)
```

FileConn 返回与打开的文件 f 对应的网络连接的副本。调用方有责任在用完后关闭 f。关闭 c 不影响 f，关闭 f 也不影响 c。

<details><summary>英文原文</summary>

```text
FileConn returns a copy of the network connection corresponding to the open file f. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.
```

</details>

### `FileListener`

```go
func FileListener(f *os.File) (ln Listener, err error)
```

FileListener 返回与打开的文件 f 对应的网络监听器的副本。调用方有责任在用完后关闭 ln。关闭 ln 不影响 f，关闭 f 也不影响 ln。

<details><summary>英文原文</summary>

```text
FileListener returns a copy of the network listener corresponding to the open file f. It is the caller's responsibility to close ln when finished. Closing ln does not affect f, and closing f does not affect ln.
```

</details>

### `FilePacketConn`

```go
func FilePacketConn(f *os.File) (c PacketConn, err error)
```

FilePacketConn 返回与打开的文件 f 对应的数据包网络连接的副本。调用方有责任在用完后关闭 f。关闭 c 不影响 f，关闭 f 也不影响 c。

<details><summary>英文原文</summary>

```text
FilePacketConn returns a copy of the packet network connection corresponding to the open file f. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.
```

</details>

### `InterfaceAddrs`

```go
func InterfaceAddrs() ([]Addr, error)
```

InterfaceAddrs 返回系统的单播接口地址列表。

返回的列表不标识关联的接口；更多细节请使用 Interfaces 和 Interface.Addrs。

<details><summary>英文原文</summary>

```text
InterfaceAddrs returns a list of the system's unicast interface addresses.

The returned list does not identify the associated interface; use Interfaces and Interface.Addrs for more detail.
```

</details>

### `InterfaceByIndex`

```go
func InterfaceByIndex(index int) (*Interface, error)
```

InterfaceByIndex 返回由 index 指定的接口。

在 Solaris 上，它返回共享同一逻辑数据链路的某个逻辑网络接口；若需更精确，请使用 InterfaceByName。

<details><summary>英文原文</summary>

```text
InterfaceByIndex returns the interface specified by index.

On Solaris, it returns one of the logical network interfaces sharing the logical data link; for more precision use InterfaceByName.
```

</details>

### `InterfaceByName`

```go
func InterfaceByName(name string) (*Interface, error)
```

InterfaceByName 返回由 name 指定的接口。

<details><summary>英文原文</summary>

```text
InterfaceByName returns the interface specified by name.
```

</details>

### `Interfaces`

```go
func Interfaces() ([]Interface, error)
```

Interfaces 返回系统的网络接口列表。

<details><summary>英文原文</summary>

```text
Interfaces returns a list of the system's network interfaces.
```

</details>

### `JoinHostPort`

```go
func JoinHostPort(host, port string) string
```

JoinHostPort 把 host 和 port 组合成 "host:port" 形式的网络地址。若 host 中含冒号（如字面量 IPv6 地址中的情况），则 JoinHostPort 返回 "[host]:port"。

host 和 port 参数的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
JoinHostPort combines host and port into a network address of the form "host:port". If host contains a colon, as found in literal IPv6 addresses, then JoinHostPort returns "[host]:port".

See func Dial for a description of the host and port parameters.
```

</details>

### `Listen`

```go
func Listen(network, address string) (Listener, error)
```

Listen 在本地网络地址上通告。

network 必须是 "tcp"、"tcp4"、"tcp6"、"unix" 或 "unixpacket"。

对于 TCP 网络，若 address 参数中的 host 为空或是字面量未指定 IP 地址，Listen 会监听本地系统所有可用的单播和任播 IP 地址。若只想使用 IPv4，请使用网络 "tcp4"。address 可以使用主机名，但不推荐这样做，因为它最多只会为该主机的其中一个 IP 地址创建监听器。若 address 参数中的 port 为空或为 "0"，如 "127.0.0.1:" 或 "[::1]:0"，则会自动选择一个端口号。可以用 Listener 的 Addr 方法查看所选的端口。

network 和 address 参数的说明参见 func Dial。

Listen 内部使用 context.Background；若要指定 context，请使用 ListenConfig.Listen。

<details><summary>英文原文</summary>

```text
Listen announces on the local network address.

The network must be "tcp", "tcp4", "tcp6", "unix" or "unixpacket".

For TCP networks, if the host in the address parameter is empty or a literal unspecified IP address, Listen listens on all available unicast and anycast IP addresses of the local system. To only use IPv4, use network "tcp4". The address can use a host name, but this is not recommended, because it will create a listener for at most one of the host's IP addresses. If the port in the address parameter is empty or "0", as in "127.0.0.1:" or "[::1]:0", a port number is automatically chosen. The Addr method of Listener can be used to discover the chosen port.

See func Dial for a description of the network and address parameters.

Listen uses context.Background internally; to specify the context, use ListenConfig.Listen.
```

</details>

### `ListenIP`

```go
func ListenIP(network string, laddr *IPAddr) (*IPConn, error)
```

ListenIP 对 IP 网络的作用类似于 ListenPacket。

network 必须是 IP 网络名；详见 func Dial。

若 laddr 的 IP 字段为 nil 或未指定 IP 地址，ListenIP 会监听本地系统所有可用的 IP 地址，但组播 IP 地址除外。

<details><summary>英文原文</summary>

```text
ListenIP acts like ListenPacket for IP networks.

The network must be an IP network name; see func Dial for details.

If the IP field of laddr is nil or an unspecified IP address, ListenIP listens on all available IP addresses of the local system except multicast IP addresses.
```

</details>

### `ListenMulticastUDP`

```go
func ListenMulticastUDP(network string, ifi *Interface, gaddr *UDPAddr) (*UDPConn, error)
```

ListenMulticastUDP 对 UDP 网络的作用类似于 ListenPacket，但会在特定网络接口上接受一个组地址。

network 必须是 UDP 网络名；详见 func Dial。

ListenMulticastUDP 会监听本地系统所有可用的 IP 地址，包括该组播 IP 组地址。若 ifi 为 nil，ListenMulticastUDP 会使用系统分配的组播接口，但不推荐这样做，因为该分配依赖于平台，有时可能还需要路由配置。若 gaddr 的 Port 字段为 0，则会自动选择一个端口号。

ListenMulticastUDP 只是为了方便简单、小型的应用。通用场景可使用 golang.org/x/net/ipv4 和 golang.org/x/net/ipv6 包。

注意，ListenMulticastUDP 会在 IPPROTO_IP 下把 IP_MULTICAST_LOOP 套接字选项设为 0，以禁用组播数据包的环回。

<details><summary>英文原文</summary>

```text
ListenMulticastUDP acts like ListenPacket for UDP networks but takes a group address on a specific network interface.

The network must be a UDP network name; see func Dial for details.

ListenMulticastUDP listens on all available IP addresses of the local system including the group, multicast IP address. If ifi is nil, ListenMulticastUDP uses the system-assigned multicast interface, although this is not recommended because the assignment depends on platforms and sometimes it might require routing configuration. If the Port field of gaddr is 0, a port number is automatically chosen.

ListenMulticastUDP is just for convenience of simple, small applications. There are golang.org/x/net/ipv4 and golang.org/x/net/ipv6 packages for general purpose uses.

Note that ListenMulticastUDP will set the IP_MULTICAST_LOOP socket option to 0 under IPPROTO_IP, to disable loopback of multicast packets.
```

</details>

### `ListenPacket`

```go
func ListenPacket(network, address string) (PacketConn, error)
```

ListenPacket 在本地网络地址上通告。

network 必须是 "udp"、"udp4"、"udp6"、"unixgram"，或某种 IP 传输。IP 传输为 "ip"、"ip4" 或 "ip6" 后跟冒号以及字面量协议号或协议名，如 "ip:1" 或 "ip:icmp"。

对于 UDP 和 IP 网络，若 address 参数中的 host 为空或是字面量未指定 IP 地址，ListenPacket 会监听本地系统所有可用的 IP 地址，但组播 IP 地址除外。若只想使用 IPv4，请使用网络 "udp4" 或 "ip4:proto"。address 可以使用主机名，但不推荐这样做，因为它最多只会为该主机的其中一个 IP 地址创建监听器。若 address 参数中的 port 为空或为 "0"，如 "127.0.0.1:" 或 "[::1]:0"，则会自动选择一个端口号。可以用 PacketConn 的 LocalAddr 方法查看所选的端口。

network 和 address 参数的说明参见 func Dial。

ListenPacket 内部使用 context.Background；若要指定 context，请使用 ListenConfig.ListenPacket。

<details><summary>英文原文</summary>

```text
ListenPacket announces on the local network address.

The network must be "udp", "udp4", "udp6", "unixgram", or an IP transport. The IP transports are "ip", "ip4", or "ip6" followed by a colon and a literal protocol number or a protocol name, as in "ip:1" or "ip:icmp".

For UDP and IP networks, if the host in the address parameter is empty or a literal unspecified IP address, ListenPacket listens on all available IP addresses of the local system except multicast IP addresses. To only use IPv4, use network "udp4" or "ip4:proto". The address can use a host name, but this is not recommended, because it will create a listener for at most one of the host's IP addresses. If the port in the address parameter is empty or "0", as in "127.0.0.1:" or "[::1]:0", a port number is automatically chosen. The LocalAddr method of PacketConn can be used to discover the chosen port.

See func Dial for a description of the network and address parameters.

ListenPacket uses context.Background internally; to specify the context, use ListenConfig.ListenPacket.
```

</details>

### `ListenTCP`

```go
func ListenTCP(network string, laddr *TCPAddr) (*TCPListener, error)
```

ListenTCP 对 TCP 网络的作用类似于 Listen。

network 必须是 TCP 网络名；详见 func Dial。

若 laddr 的 IP 字段为 nil 或未指定 IP 地址，ListenTCP 会监听本地系统所有可用的单播和任播 IP 地址。若 laddr 的 Port 字段为 0，则会自动选择一个端口号。

<details><summary>英文原文</summary>

```text
ListenTCP acts like Listen for TCP networks.

The network must be a TCP network name; see func Dial for details.

If the IP field of laddr is nil or an unspecified IP address, ListenTCP listens on all available unicast and anycast IP addresses of the local system. If the Port field of laddr is 0, a port number is automatically chosen.
```

</details>

### `ListenUDP`

```go
func ListenUDP(network string, laddr *UDPAddr) (*UDPConn, error)
```

ListenUDP 对 UDP 网络的作用类似于 ListenPacket。

network 必须是 UDP 网络名；详情参见 func Dial。

如果 laddr 的 IP 字段为 nil 或者是未指定 IP 地址，ListenUDP 会在本地系统上所有可用的 IP 地址上监听，但组播 IP 地址除外。如果 laddr 的 Port 字段为 0，则会自动选择一个端口号。

<details><summary>英文原文</summary>

```text
ListenUDP acts like ListenPacket for UDP networks.

The network must be a UDP network name; see func Dial for details.

If the IP field of laddr is nil or an unspecified IP address, ListenUDP listens on all available IP addresses of the local system except multicast IP addresses. If the Port field of laddr is 0, a port number is automatically chosen.
```

</details>

### `ListenUnix`

```go
func ListenUnix(network string, laddr *UnixAddr) (*UnixListener, error)
```

ListenUnix 的行为与针对 Unix 网络的 Listen 类似。

network 必须是 "unix" 或 "unixpacket"。

<details><summary>英文原文</summary>

```text
ListenUnix acts like Listen for Unix networks.

The network must be "unix" or "unixpacket".
```

</details>

### `ListenUnixgram`

```go
func ListenUnixgram(network string, laddr *UnixAddr) (*UnixConn, error)
```

ListenUnixgram 的行为与针对 Unix 网络的 ListenPacket 类似。

network 必须是 "unixgram"。

<details><summary>英文原文</summary>

```text
ListenUnixgram acts like ListenPacket for Unix networks.

The network must be "unixgram".
```

</details>

### `LookupAddr`

```go
func LookupAddr(addr string) (names []string, err error)
```

LookupAddr 对给定的地址执行反向查找，返回映射到该地址的名称列表。

返回的名称会经过校验，确保是格式正确的表示格式域名。如果响应中包含无效名称，这些记录会被过滤掉，并会随其余结果（如果有）一起返回一个错误。

使用主机 C 库解析器时，最多只会返回一个结果。要绕过主机解析器，请使用自定义的 Resolver。

LookupAddr 内部使用 context.Background；要指定 context，请使用 Resolver.LookupAddr。

<details><summary>英文原文</summary>

```text
LookupAddr performs a reverse lookup for the given address, returning a list of names mapping to that address.

The returned names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

When using the host C library resolver, at most one result will be returned. To bypass the host resolver, use a custom Resolver.

LookupAddr uses context.Background internally; to specify the context, use Resolver.LookupAddr.
```

</details>

### `LookupCNAME`

```go
func LookupCNAME(host string) (cname string, err error)
```

LookupCNAME 返回给定主机的规范名称。不关心规范名称的调用方可以直接调用 LookupHost 或 LookupIP；二者在查找过程中都会负责解析规范名称。

规范名称是跟随零个或多个 CNAME 记录之后的最终名称。只要 host 能解析出地址记录，LookupCNAME 就不会因 host 不含 DNS "CNAME" 记录而返回错误。

返回的规范名称会经过校验，确保是格式正确的表示格式域名。

LookupCNAME 内部使用 context.Background；要指定 context，请使用 Resolver.LookupCNAME。

<details><summary>英文原文</summary>

```text
LookupCNAME returns the canonical name for the given host. Callers that do not care about the canonical name can call LookupHost or LookupIP directly; both take care of resolving the canonical name as part of the lookup.

A canonical name is the final name after following zero or more CNAME records. LookupCNAME does not return an error if host does not contain DNS "CNAME" records, as long as host resolves to address records.

The returned canonical name is validated to be a properly formatted presentation-format domain name.

LookupCNAME uses context.Background internally; to specify the context, use Resolver.LookupCNAME.
```

</details>

### `LookupHost`

```go
func LookupHost(host string) (addrs []string, err error)
```

LookupHost 使用本地解析器查找给定的主机。它返回该主机地址的切片。

LookupHost 内部使用 context.Background；要指定 context，请使用 Resolver.LookupHost。

<details><summary>英文原文</summary>

```text
LookupHost looks up the given host using the local resolver. It returns a slice of that host's addresses.

LookupHost uses context.Background internally; to specify the context, use Resolver.LookupHost.
```

</details>

### `LookupIP`

```go
func LookupIP(host string) ([]IP, error)
```

LookupIP 使用本地解析器查找 host。它返回该主机的 IPv4 和 IPv6 地址的切片。

<details><summary>英文原文</summary>

```text
LookupIP looks up host using the local resolver. It returns a slice of that host's IPv4 and IPv6 addresses.
```

</details>

### `LookupMX`

```go
func LookupMX(name string) ([]*MX, error)
```

LookupMX 返回给定域名的 DNS MX 记录，并按优先级排序。

返回的邮件服务器名称会经过校验，确保是格式正确的表示格式域名，或是数字形式的 IP 地址。如果响应中包含无效名称，这些记录会被过滤掉，并会随其余结果（如果有）一起返回一个错误。

LookupMX 内部使用 context.Background；要指定 context，请使用 Resolver.LookupMX。

<details><summary>英文原文</summary>

```text
LookupMX returns the DNS MX records for the given domain name sorted by preference.

The returned mail server names are validated to be properly formatted presentation-format domain names, or numeric IP addresses. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

LookupMX uses context.Background internally; to specify the context, use Resolver.LookupMX.
```

</details>

### `LookupNS`

```go
func LookupNS(name string) ([]*NS, error)
```

LookupNS 返回给定域名的 DNS NS 记录。

返回的名称服务器名称会经过校验，确保是格式正确的表示格式域名。如果响应中包含无效名称，这些记录会被过滤掉，并会随其余结果（如果有）一起返回一个错误。

LookupNS 内部使用 context.Background；要指定 context，请使用 Resolver.LookupNS。

<details><summary>英文原文</summary>

```text
LookupNS returns the DNS NS records for the given domain name.

The returned name server names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.

LookupNS uses context.Background internally; to specify the context, use Resolver.LookupNS.
```

</details>

### `LookupPort`

```go
func LookupPort(network, service string) (port int, err error)
```

LookupPort 查找给定 network 和 service 对应的端口。

LookupPort 内部使用 context.Background；要指定 context，请使用 Resolver.LookupPort。

<details><summary>英文原文</summary>

```text
LookupPort looks up the port for the given network and service.

LookupPort uses context.Background internally; to specify the context, use Resolver.LookupPort.
```

</details>

### `LookupSRV`

```go
func LookupSRV(service, proto, name string) (cname string, addrs []*SRV, err error)
```

LookupSRV 尝试解析给定 service、proto 和域名的 SRV 查询。proto 为 "tcp" 或 "udp"。返回的记录按优先级排序，并在同一优先级内按权重随机化。

LookupSRV 按照 RFC 2782 构造要查找的 DNS 名称。也就是说，它查找 _service._proto.name。为了照顾那些以非标准名称发布 SRV 记录的服务，如果 service 和 proto 都是空字符串，LookupSRV 会直接查找 name。

返回的 cname 是第一条 SRV 应答记录中的所有者名称，通常是构造出的 DNS 名称（_service._proto.name），但如果 CNAME 记录把查询重定向到另一个名称，则可能不同。

返回的服务名会经过校验，确保是格式正确的表示格式域名。如果响应中包含无效名称，这些记录会被过滤掉，并会随其余结果（如果有）一起返回一个错误。

<details><summary>英文原文</summary>

```text
LookupSRV tries to resolve an SRV query of the given service, protocol, and domain name. The proto is "tcp" or "udp". The returned records are sorted by priority and randomized by weight within a priority.

LookupSRV constructs the DNS name to look up following RFC 2782. That is, it looks up _service._proto.name. To accommodate services publishing SRV records under non-standard names, if both service and proto are empty strings, LookupSRV looks up name directly.

The returned cname is the owner name from the first SRV answer record, which is typically the constructed DNS name (_service._proto.name) but may differ if CNAME records redirect the query to another name.

The returned service names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.
```

</details>

### `LookupTXT`

```go
func LookupTXT(name string) ([]string, error)
```

LookupTXT 返回给定域名的 DNS TXT 记录。

如果一条 DNS TXT 记录包含多个字符串，它们会被拼接成单个字符串。

LookupTXT 内部使用 context.Background；要指定 context，请使用 Resolver.LookupTXT。

<details><summary>英文原文</summary>

```text
LookupTXT returns the DNS TXT records for the given domain name.

If a DNS TXT record holds multiple strings, they are concatenated as a single string.

LookupTXT uses context.Background internally; to specify the context, use Resolver.LookupTXT.
```

</details>

### `ParseCIDR`

```go
func ParseCIDR(s string) (IP, *IPNet, error)
```

ParseCIDR 把 s 解析为 CIDR 表示法的 IP 地址和前缀长度，例如 "192.0.2.0/24" 或 "2001:db8::/32"，其定义见 RFC 4632 和 RFC 4291。

它返回该 IP 地址以及由该 IP 和前缀长度所隐含的网络。例如，ParseCIDR("192.0.2.1/24") 返回 IP 地址 192.0.2.1 和网络 192.0.2.0/24。

<details><summary>英文原文</summary>

```text
ParseCIDR parses s as a CIDR notation IP address and prefix length, like "192.0.2.0/24" or "2001:db8::/32", as defined in RFC 4632 and RFC 4291.

It returns the IP address and the network implied by the IP and prefix length. For example, ParseCIDR("192.0.2.1/24") returns the IP address 192.0.2.1 and the network 192.0.2.0/24.
```

</details>

### `ParseMAC`

```go
func ParseMAC(s string) (hw HardwareAddr, err error)
```

ParseMAC 把 s 解析为 IEEE 802 MAC-48、EUI-48、EUI-64 或 20 字节的 IP over InfiniBand 链路层地址，采用下列格式之一：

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

<details><summary>英文原文</summary>

```text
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
```

</details>

### `Pipe`

```go
func Pipe() (Conn, Conn)
```

Pipe 创建一个同步的、内存中的全双工网络连接；两端都实现 Conn 接口。一端的读取与另一端的写入相配对，数据直接在两端之间复制；没有内部缓冲。

<details><summary>英文原文</summary>

```text
Pipe creates a synchronous, in-memory, full duplex network connection; both ends implement the Conn interface. Reads on one end are matched with writes on the other, copying data directly between the two; there is no internal buffering.
```

</details>

### `ResolveIPAddr`

```go
func ResolveIPAddr(network, address string) (*IPAddr, error)
```

ResolveIPAddr 返回 IP 端点的地址。

network 必须是 IP 网络名。

如果 address 参数中的 host 不是字面量 IP 地址，ResolveIPAddr 会把该地址解析为 IP 端点的地址。否则，它把该地址解析为字面量 IP 地址。address 参数可以使用主机名，但不推荐这样做，因为它最多只会返回该主机名 IP 地址中的一个。

network 和 address 参数的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
ResolveIPAddr returns an address of IP end point.

The network must be an IP network name.

If the host in the address parameter is not a literal IP address, ResolveIPAddr resolves the address to an address of IP end point. Otherwise, it parses the address as a literal IP address. The address parameter can use a host name, but this is not recommended, because it will return at most one of the host name's IP addresses.

See func Dial for a description of the network and address parameters.
```

</details>

### `ResolveTCPAddr`

```go
func ResolveTCPAddr(network, address string) (*TCPAddr, error)
```

ResolveTCPAddr 返回 TCP 端点的地址。

network 必须是 TCP 网络名。

如果 address 参数中的 host 不是字面量 IP 地址，或者端口不是字面量端口号，ResolveTCPAddr 会把该地址解析为 TCP 端点的地址。否则，它把该地址解析为一对字面量 IP 地址和端口号。address 参数可以使用主机名，但不推荐这样做，因为它最多只会返回该主机名 IP 地址中的一个。

network 和 address 参数的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
ResolveTCPAddr returns an address of TCP end point.

The network must be a TCP network name.

If the host in the address parameter is not a literal IP address or the port is not a literal port number, ResolveTCPAddr resolves the address to an address of TCP end point. Otherwise, it parses the address as a pair of literal IP address and port number. The address parameter can use a host name, but this is not recommended, because it will return at most one of the host name's IP addresses.

See func Dial for a description of the network and address parameters.
```

</details>

### `ResolveUDPAddr`

```go
func ResolveUDPAddr(network, address string) (*UDPAddr, error)
```

ResolveUDPAddr 返回 UDP 端点的地址。

network 必须是 UDP 网络名。

如果 address 参数中的 host 不是字面量 IP 地址，或者端口不是字面量端口号，ResolveUDPAddr 会把该地址解析为 UDP 端点的地址。否则，它把该地址解析为一对字面量 IP 地址和端口号。address 参数可以使用主机名，但不推荐这样做，因为它最多只会返回该主机名 IP 地址中的一个。

network 和 address 参数的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
ResolveUDPAddr returns an address of UDP end point.

The network must be a UDP network name.

If the host in the address parameter is not a literal IP address or the port is not a literal port number, ResolveUDPAddr resolves the address to an address of UDP end point. Otherwise, it parses the address as a pair of literal IP address and port number. The address parameter can use a host name, but this is not recommended, because it will return at most one of the host name's IP addresses.

See func Dial for a description of the network and address parameters.
```

</details>

### `ResolveUnixAddr`

```go
func ResolveUnixAddr(network, address string) (*UnixAddr, error)
```

ResolveUnixAddr 返回 Unix 域套接字端点的地址。

network 必须是 Unix 网络名。

network 和 address 参数的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
ResolveUnixAddr returns an address of Unix domain socket end point.

The network must be a Unix network name.

See func Dial for a description of the network and address parameters.
```

</details>

### `SplitHostPort`

```go
func SplitHostPort(hostport string) (host, port string, err error)
```

SplitHostPort 把形如 "host:port"、"host%zone:port"、"[host]:port" 或 "[host%zone]:port" 的网络地址拆分为 host 或 host%zone 以及 port。

hostport 中的字面量 IPv6 地址必须用方括号括起来，例如 "[::1]:80"、"[::1%lo0]:80"。

hostport 参数以及 host 和 port 结果的说明参见 func Dial。

<details><summary>英文原文</summary>

```text
SplitHostPort splits a network address of the form "host:port", "host%zone:port", "[host]:port" or "[host%zone]:port" into host or host%zone and port.

A literal IPv6 address in hostport must be enclosed in square brackets, as in "[::1]:80", "[::1%lo0]:80".

See func Dial for a description of the hostport parameter, and host and port results.
```

</details>

---

## 六、类型

### `type Addr`

```go
type Addr interface {
	Network() string // name of the network (for example, "tcp", "udp")
	String() string  // string form of address (for example, "192.0.2.1:25", "[2001:db8::1]:80")
}
```

Addr 表示网络端点地址。

Addr.Network 和 Addr.String 这两个方法按惯例返回可作为 Dial 参数的字符串，但字符串的确切形式和含义由具体实现决定。

<details><summary>英文原文</summary>

```text
Addr represents a network end point address.

The two methods Addr.Network and Addr.String conventionally return strings that can be passed as the arguments to Dial, but the exact form and meaning of the strings is up to the implementation.
```

</details>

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

Buffers 包含零个或多个要写入的字节段。

在某些机器上，对于某些类型的连接，这会被优化为操作系统特有的批量写入操作（例如 "writev"）。

<details><summary>英文原文</summary>

```text
Buffers contains zero or more runs of bytes to write.

On certain machines, for certain types of connections, this is optimized into an OS-specific batch write operation (such as "writev").
```

</details>

#### `Buffers.Read`

```go
func (v *Buffers) Read(p []byte) (n int, err error)
```

从缓冲区读取。

Read 为 Buffers 实现 io.Reader。

Read 会修改切片 v 以及 0 <= i < len(v) 的 v[i]，但不会修改任何 i、j 的 v[i][j]。

<details><summary>英文原文</summary>

```text
Read from the buffers.

Read implements io.Reader for Buffers.

Read modifies the slice v as well as v[i] for 0 <= i < len(v), but does not modify v[i][j] for any i, j.
```

</details>

#### `Buffers.WriteTo`

```go
func (v *Buffers) WriteTo(w io.Writer) (n int64, err error)
```

WriteTo 把各缓冲区的内容写入 w。

WriteTo 为 Buffers 实现 io.WriterTo。

WriteTo 会修改切片 v 以及 0 <= i < len(v) 的 v[i]，但不会修改任何 i、j 的 v[i][j]。

<details><summary>英文原文</summary>

```text
WriteTo writes contents of the buffers to w.

WriteTo implements io.WriterTo for Buffers.

WriteTo modifies the slice v as well as v[i] for 0 <= i < len(v), but does not modify v[i][j] for any i, j.
```

</details>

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

Conn 是一种通用的、面向流的网络连接。

多个 goroutine 可以同时调用 Conn 上的方法。

<details><summary>英文原文</summary>

```text
Conn is a generic stream-oriented network connection.

Multiple goroutines may invoke methods on a Conn simultaneously.
```

</details>

### `type DNSConfigError`

```go
type DNSConfigError struct {
	Err error
}
```

DNSConfigError 表示读取本机 DNS 配置时发生的错误。（已不再使用；为保持兼容性而保留。）

<details><summary>英文原文</summary>

```text
DNSConfigError represents an error reading the machine's DNS configuration. (No longer used; kept for compatibility.)
```

</details>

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

DNSError 表示 DNS 查找错误。

<details><summary>英文原文</summary>

```text
DNSError represents a DNS lookup error.
```

</details>

#### `DNSError.Error`

```go
func (e *DNSError) Error() string
```

#### `DNSError.Temporary`

```go
func (e *DNSError) Temporary() bool
```

Temporary 报告该 DNS 错误是否已知为暂时性的。这并不总是可知；DNS 查找可能因暂时性错误而失败，并返回一个 Temporary 返回 false 的 DNSError。

<details><summary>英文原文</summary>

```text
Temporary reports whether the DNS error is known to be temporary. This is not always known; a DNS lookup may fail due to a temporary error and return a DNSError for which Temporary returns false.
```

</details>

#### `DNSError.Timeout`

```go
func (e *DNSError) Timeout() bool
```

Timeout 报告该 DNS 查找是否已知超时。这并不总是可知；DNS 查找可能因超时而失败，并返回一个 Timeout 返回 false 的 DNSError。

<details><summary>英文原文</summary>

```text
Timeout reports whether the DNS lookup is known to have timed out. This is not always known; a DNS lookup may fail due to a timeout and return a DNSError for which Timeout returns false.
```

</details>

#### `DNSError.Unwrap`

```go
func (e *DNSError) Unwrap() error
```

Unwrap 返回 e.UnwrapErr。

<details><summary>英文原文</summary>

```text
Unwrap returns e.UnwrapErr.
```

</details>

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

Dialer 包含用于连接到某个地址的选项。

每个字段的零值等价于拨号时不使用该选项。因此，用 Dialer 的零值拨号等价于直接调用 Dial 函数。

并发调用 Dialer 的方法是安全的。

<details><summary>英文原文</summary>

```text
A Dialer contains options for connecting to an address.

The zero value for each field is equivalent to dialing without that option. Dialing with the zero value of Dialer is therefore equivalent to just calling the Dial function.

It is safe to call Dialer's methods concurrently.
```

</details>

#### `Dialer.Dial`

```go
func (d *Dialer) Dial(network, address string) (Conn, error)
```

Dial 连接到指定网络上的地址。

关于 network 和 address 参数的说明，参见 func Dial。

Dial 在内部使用 context.Background；若要指定 context，请使用 Dialer.DialContext。

<details><summary>英文原文</summary>

```text
Dial connects to the address on the named network.

See func Dial for a description of the network and address parameters.

Dial uses context.Background internally; to specify the context, use Dialer.DialContext.
```

</details>

#### `Dialer.DialContext`

```go
func (d *Dialer) DialContext(ctx context.Context, network, address string) (Conn, error)
```

DialContext 使用所提供的 context 连接到指定网络上的地址。

所提供的 Context 必须非 nil。若 context 在连接完成前到期，则返回错误。一旦成功连接，context 的任何到期都不会影响该连接。

使用 TCP 时，如果 address 参数中的主机解析为多个网络地址，则任何拨号超时（来自 d.Timeout 或 ctx）会分摊到每次连续的拨号上，使每次拨号获得适当的连接时间份额。例如，若某主机有 4 个 IP 地址且超时为 1 分钟，则连接到每个单独地址都会被给予 15 秒来完成，之后再尝试下一个。

关于 network 和 address 参数的说明，参见 func Dial。

<details><summary>英文原文</summary>

```text
DialContext connects to the address on the named network using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

When using TCP, and the host in the address parameter resolves to multiple network addresses, any dial timeout (from d.Timeout or ctx) is spread over each consecutive dial, such that each is given an appropriate fraction of the time to connect. For example, if a host has 4 IP addresses and the timeout is 1 minute, the connect to each single address will be given 15 seconds to complete before trying the next one.

See func Dial for a description of the network and address parameters.
```

</details>

#### `Dialer.DialIP`

```go
func (d *Dialer) DialIP(ctx context.Context, network string, laddr netip.Addr, raddr netip.Addr) (*IPConn, error)
```

DialIP 对 IP 网络的作用类似于 Dial，并使用所提供的 context。

所提供的 Context 必须非 nil。若 context 在连接完成前到期，则返回错误。一旦成功连接，context 的任何到期都不会影响该连接。

network 必须是 IP 网络名；详情参见 func Dial。

<details><summary>英文原文</summary>

```text
DialIP acts like Dial for IP networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be an IP network name; see func Dial for details.
```

</details>

#### `Dialer.DialTCP`

```go
func (d *Dialer) DialTCP(ctx context.Context, network string, laddr netip.AddrPort, raddr netip.AddrPort) (*TCPConn, error)
```

DialTCP 对 TCP 网络的作用类似于 Dial，并使用所提供的 context。

所提供的 Context 必须非 nil。若 context 在连接完成前到期，则返回错误。一旦成功连接，context 的任何到期都不会影响该连接。

network 必须是 TCP 网络名；详情参见 func Dial。

<details><summary>英文原文</summary>

```text
DialTCP acts like Dial for TCP networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be a TCP network name; see func Dial for details.
```

</details>

#### `Dialer.DialUDP`

```go
func (d *Dialer) DialUDP(ctx context.Context, network string, laddr netip.AddrPort, raddr netip.AddrPort) (*UDPConn, error)
```

DialUDP 对 UDP 网络的作用类似于 Dial，并使用所提供的 context。

所提供的 Context 必须非 nil。若 context 在连接完成前到期，则返回错误。一旦成功连接，context 的任何到期都不会影响该连接。

network 必须是 UDP 网络名；详情参见 func Dial。

<details><summary>英文原文</summary>

```text
DialUDP acts like Dial for UDP networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be a UDP network name; see func Dial for details.
```

</details>

#### `Dialer.DialUnix`

```go
func (d *Dialer) DialUnix(ctx context.Context, network string, laddr *UnixAddr, raddr *UnixAddr) (*UnixConn, error)
```

DialUnix 对 Unix 网络的作用类似于 Dial，并使用所提供的 context。

所提供的 Context 必须非 nil。若 context 在连接完成前到期，则返回错误。一旦成功连接，context 的任何到期都不会影响该连接。

network 必须是 Unix 网络名；详情参见 func Dial。

<details><summary>英文原文</summary>

```text
DialUnix acts like Dial for Unix networks using the provided context.

The provided Context must be non-nil. If the context expires before the connection is complete, an error is returned. Once successfully connected, any expiration of the context will not affect the connection.

The network must be a Unix network name; see func Dial for details.
```

</details>

#### `Dialer.MultipathTCP`

```go
func (d *Dialer) MultipathTCP() bool
```

MultipathTCP 报告是否将使用 MPTCP。

该方法不会检查操作系统是否支持 MPTCP。

<details><summary>英文原文</summary>

```text
MultipathTCP reports whether MPTCP will be used.

This method doesn't check if MPTCP is supported by the operating system or not.
```

</details>

#### `Dialer.SetMultipathTCP`

```go
func (d *Dialer) SetMultipathTCP(use bool)
```

SetMultipathTCP 指示各 Dial 方法在操作系统支持的情况下使用或不使用 MPTCP。该方法会覆盖系统默认值以及 GODEBUG=multipathtcp=... 设置（若有）。

如果主机上 MPTCP 不可用或服务器不支持 MPTCP，各 Dial 方法将回退到 TCP。

<details><summary>英文原文</summary>

```text
SetMultipathTCP directs the Dial methods to use, or not use, MPTCP, if supported by the operating system. This method overrides the system default and the GODEBUG=multipathtcp=... setting if any.

If MPTCP is not available on the host or not supported by the server, the Dial methods will fall back to TCP.
```

</details>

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

Error 表示一个网络错误。

<details><summary>英文原文</summary>

```text
An Error represents a network error.
```

</details>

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

HardwareAddr 表示一个物理硬件地址。

<details><summary>英文原文</summary>

```text
A HardwareAddr represents a physical hardware address.
```

</details>

#### `HardwareAddr.String`

```go
func (a HardwareAddr) String() string
```

### `type IP`

```go
type IP []byte
```

IP 是单个 IP 地址，即一个字节切片。本包中的函数接受 4 字节（IPv4）或 16 字节（IPv6）切片作为输入。

请注意，在本文档中，把某个 IP 地址称为 IPv4 地址或 IPv6 地址是该地址的语义属性，而不只是字节切片的长度：一个 16 字节的切片仍然可以是 IPv4 地址。

<details><summary>英文原文</summary>

```text
An IP is a single IP address, a slice of bytes. Functions in this package accept either 4-byte (IPv4) or 16-byte (IPv6) slices as input.

Note that in this documentation, referring to an IP address as an IPv4 address or an IPv6 address is a semantic property of the address, not just the length of the byte slice: a 16-byte slice can still be an IPv4 address.
```

</details>

*构造与相关函数（包级，返回 `IP`）—— 共 2 个*

#### `IPv4`

```go
func IPv4(a, b, c, d byte) IP
```

IPv4 返回 IPv4 地址 a.b.c.d 的 IP 地址（16 字节形式）。

<details><summary>英文原文</summary>

```text
IPv4 returns the IP address (in 16-byte form) of the IPv4 address a.b.c.d.
```

</details>

#### `ParseIP`

```go
func ParseIP(s string) IP
```

ParseIP 把 s 解析为一个 IP 地址并返回结果。字符串 s 可以是 IPv4 点分十进制（"192.0.2.1"）、IPv6（"2001:db8::68"）或 IPv4 映射的 IPv6（"::ffff:192.0.2.1"）形式。若 s 不是 IP 地址的有效文本表示，ParseIP 返回 nil。返回的地址总是 16 字节，IPv4 地址以 IPv4 映射的 IPv6 形式返回。

<details><summary>英文原文</summary>

```text
ParseIP parses s as an IP address, returning the result. The string s can be in IPv4 dotted decimal ("192.0.2.1"), IPv6 ("2001:db8::68"), or IPv4-mapped IPv6 ("::ffff:192.0.2.1") form. If s is not a valid textual representation of an IP address, ParseIP returns nil. The returned address is always 16 bytes, IPv4 addresses are returned in IPv4-mapped IPv6 form.
```

</details>

#### `IP.AppendText`

```go
func (ip IP) AppendText(b []byte) ([]byte, error)
```

AppendText 实现 encoding.TextAppender 接口。其编码与 IP.String 返回的相同，只有一个例外：当 len(ip) 为零时，它不追加任何内容。

<details><summary>英文原文</summary>

```text
AppendText implements the encoding.TextAppender interface. The encoding is the same as returned by IP.String, with one exception: When len(ip) is zero, it appends nothing.
```

</details>

#### `IP.DefaultMask`

```go
func (ip IP) DefaultMask() IPMask
```

DefaultMask 返回 IP 地址 ip 的默认 IP 掩码。只有 IPv4 地址才有默认掩码；若 ip 不是有效的 IPv4 地址，DefaultMask 返回 nil。

<details><summary>英文原文</summary>

```text
DefaultMask returns the default IP mask for the IP address ip. Only IPv4 addresses have default masks; DefaultMask returns nil if ip is not a valid IPv4 address.
```

</details>

#### `IP.Equal`

```go
func (ip IP) Equal(x IP) bool
```

Equal 报告 ip 和 x 是否为同一个 IP 地址。一个 IPv4 地址与该地址的 IPv6 形式被视为相等。

<details><summary>英文原文</summary>

```text
Equal reports whether ip and x are the same IP address. An IPv4 address and that same address in IPv6 form are considered to be equal.
```

</details>

#### `IP.IsGlobalUnicast`

```go
func (ip IP) IsGlobalUnicast() bool
```

IsGlobalUnicast 报告 ip 是否为全局单播地址。

全局单播地址的判定使用 RFC 1122、RFC 4632 和 RFC 4291 中定义的地址类型判定，IPv4 定向广播地址除外。即使 ip 位于 IPv4 私有地址空间或本地 IPv6 单播地址空间中，它也返回 true。

<details><summary>英文原文</summary>

```text
IsGlobalUnicast reports whether ip is a global unicast address.

The identification of global unicast addresses uses address type identification as defined in RFC 1122, RFC 4632 and RFC 4291 with the exception of IPv4 directed broadcast addresses. It returns true even if ip is in IPv4 private address space or local IPv6 unicast address space.
```

</details>

#### `IP.IsInterfaceLocalMulticast`

```go
func (ip IP) IsInterfaceLocalMulticast() bool
```

IsInterfaceLocalMulticast 报告 ip 是否为接口本地组播地址。

<details><summary>英文原文</summary>

```text
IsInterfaceLocalMulticast reports whether ip is an interface-local multicast address.
```

</details>

#### `IP.IsLinkLocalMulticast`

```go
func (ip IP) IsLinkLocalMulticast() bool
```

IsLinkLocalMulticast 报告 ip 是否为链路本地组播地址。

<details><summary>英文原文</summary>

```text
IsLinkLocalMulticast reports whether ip is a link-local multicast address.
```

</details>

#### `IP.IsLinkLocalUnicast`

```go
func (ip IP) IsLinkLocalUnicast() bool
```

IsLinkLocalUnicast 报告 ip 是否为链路本地单播地址。

<details><summary>英文原文</summary>

```text
IsLinkLocalUnicast reports whether ip is a link-local unicast address.
```

</details>

#### `IP.IsLoopback`

```go
func (ip IP) IsLoopback() bool
```

IsLoopback 报告 ip 是否为环回地址。

<details><summary>英文原文</summary>

```text
IsLoopback reports whether ip is a loopback address.
```

</details>

#### `IP.IsMulticast`

```go
func (ip IP) IsMulticast() bool
```

IsMulticast 报告 ip 是否为组播地址。

<details><summary>英文原文</summary>

```text
IsMulticast reports whether ip is a multicast address.
```

</details>

#### `IP.IsPrivate`

```go
func (ip IP) IsPrivate() bool
```

IsPrivate 根据 RFC 1918（IPv4 地址）和 RFC 4193（IPv6 地址）报告 ip 是否为私有地址。也就是说，它报告 ip 是否位于 10.0.0.0/8、172.16.0.0/12、192.168.0.0/16 或 fc00::/7 中。

IsPrivate 并不描述地址的安全属性，不应将其用于访问控制。

<details><summary>英文原文</summary>

```text
IsPrivate reports whether ip is a private address, according to RFC 1918 (IPv4 addresses) and RFC 4193 (IPv6 addresses). That is, it reports whether ip is in 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, or fc00::/7.

IsPrivate does not describe a security property of addresses, and should not be used for access control.
```

</details>

#### `IP.IsUnspecified`

```go
func (ip IP) IsUnspecified() bool
```

IsUnspecified 报告 ip 是否为未指定地址，即 IPv4 地址 "0.0.0.0" 或 IPv6 地址 "::"。

<details><summary>英文原文</summary>

```text
IsUnspecified reports whether ip is an unspecified address, either the IPv4 address "0.0.0.0" or the IPv6 address "::".
```

</details>

#### `IP.MarshalText`

```go
func (ip IP) MarshalText() ([]byte, error)
```

MarshalText 实现 encoding.TextMarshaler 接口。其编码与 IP.String 返回的相同，只有一个例外：当 len(ip) 为零时，它返回空切片。

<details><summary>英文原文</summary>

```text
MarshalText implements the encoding.TextMarshaler interface. The encoding is the same as returned by IP.String, with one exception: When len(ip) is zero, it returns an empty slice.
```

</details>

#### `IP.Mask`

```go
func (ip IP) Mask(mask IPMask) IP
```

Mask 返回用 mask 对 IP 地址 ip 做掩码运算的结果。

<details><summary>英文原文</summary>

```text
Mask returns the result of masking the IP address ip with mask.
```

</details>

#### `IP.String`

```go
func (ip IP) String() string
```

String 返回 IP 地址 ip 的字符串形式。它返回 4 种形式之一：
  - "<nil>", if ip has length 0
  - dotted decimal ("192.0.2.1"), if ip is an IPv4 or IP4-mapped IPv6
    address
  - IPv6 conforming to RFC 5952 ("2001:db8::1"), if ip is a valid IPv6
    address
  - the hexadecimal form of ip, without punctuation, if no other cases apply

<details><summary>英文原文</summary>

```text
String returns the string form of the IP address ip. It returns one of 4 forms:
  - "<nil>", if ip has length 0
  - dotted decimal ("192.0.2.1"), if ip is an IPv4 or IP4-mapped IPv6
    address
  - IPv6 conforming to RFC 5952 ("2001:db8::1"), if ip is a valid IPv6
    address
  - the hexadecimal form of ip, without punctuation, if no other cases apply
```

</details>

#### `IP.To16`

```go
func (ip IP) To16() IP
```

To16 把 IP 地址 ip 转换为 16 字节表示。若 ip 不是 IP 地址（长度不对），To16 返回 nil。

<details><summary>英文原文</summary>

```text
To16 converts the IP address ip to a 16-byte representation. If ip is not an IP address (it is the wrong length), To16 returns nil.
```

</details>

#### `IP.To4`

```go
func (ip IP) To4() IP
```

To4 把 IPv4 地址 ip 转换为 4 字节表示。若 ip 不是 IPv4 地址，To4 返回 nil。

<details><summary>英文原文</summary>

```text
To4 converts the IPv4 address ip to a 4-byte representation. If ip is not an IPv4 address, To4 returns nil.
```

</details>

#### `IP.UnmarshalText`

```go
func (ip *IP) UnmarshalText(text []byte) error
```

UnmarshalText 实现 encoding.TextUnmarshaler 接口。IP 地址需为 ParseIP 所接受的形式。

<details><summary>英文原文</summary>

```text
UnmarshalText implements the encoding.TextUnmarshaler interface. The IP address is expected in a form accepted by ParseIP.
```

</details>

### `type IPAddr`

```go
type IPAddr struct {
	IP   IP
	Zone string // IPv6 scoped addressing zone
}
```

IPAddr 表示一个 IP 端点的地址。

<details><summary>英文原文</summary>

```text
IPAddr represents the address of an IP end point.
```

</details>

#### `IPAddr.Network`

```go
func (a *IPAddr) Network() string
```

Network 返回该地址的网络名 "ip"。

<details><summary>英文原文</summary>

```text
Network returns the address's network name, "ip".
```

</details>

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

IPConn 是用于 IP 网络连接的 Conn 和 PacketConn 接口的实现。

<details><summary>英文原文</summary>

```text
IPConn is the implementation of the Conn and PacketConn interfaces for IP network connections.
```

</details>

#### `IPConn.Close`

```go
func (c *IPConn) Close() error
```

Close 关闭连接。

<details><summary>英文原文</summary>

```text
Close closes the connection.
```

</details>

#### `IPConn.File`

```go
func (c *IPConn) File() (f *os.File, err error)
```

File 返回底层 os.File 的一个副本。调用方有责任在完成后关闭 f。关闭 c 不会影响 f，关闭 f 也不会影响 c。

返回的 os.File 的文件描述符与连接的不同。试图用这个副本更改原始对象的属性，可能会也可能不会产生预期的效果。

在 Windows 上，返回的 os.File 的文件描述符无法在其他进程中使用。

<details><summary>英文原文</summary>

```text
File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.
```

</details>

#### `IPConn.LocalAddr`

```go
func (c *IPConn) LocalAddr() Addr
```

LocalAddr 返回本地网络地址。返回的 Addr 由 LocalAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.
```

</details>

#### `IPConn.Read`

```go
func (c *IPConn) Read(b []byte) (int, error)
```

Read 实现 Conn 的 Read 方法。

<details><summary>英文原文</summary>

```text
Read implements the Conn Read method.
```

</details>

#### `IPConn.ReadFrom`

```go
func (c *IPConn) ReadFrom(b []byte) (int, Addr, error)
```

ReadFrom 实现 PacketConn 的 ReadFrom 方法。

<details><summary>英文原文</summary>

```text
ReadFrom implements the PacketConn ReadFrom method.
```

</details>

#### `IPConn.ReadFromIP`

```go
func (c *IPConn) ReadFromIP(b []byte) (int, *IPAddr, error)
```

ReadFromIP 的行为与 ReadFrom 类似，但返回一个 IPAddr。

<details><summary>英文原文</summary>

```text
ReadFromIP acts like ReadFrom but returns an IPAddr.
```

</details>

#### `IPConn.ReadMsgIP`

```go
func (c *IPConn) ReadMsgIP(b, oob []byte) (n, oobn, flags int, addr *IPAddr, err error)
```

ReadMsgIP 从 c 读取一条消息，把有效载荷复制到 b，把相关联的带外数据复制到 oob。它返回复制到 b 的字节数、复制到 oob 的字节数、在该消息上设置的标志以及该消息的源地址。

包 golang.org/x/net/ipv4 和 golang.org/x/net/ipv6 可用于操作 oob 中 IP 层的套接字选项。

<details><summary>英文原文</summary>

```text
ReadMsgIP reads a message from c, copying the payload into b and the associated out-of-band data into oob. It returns the number of bytes copied into b, the number of bytes copied into oob, the flags that were set on the message and the source address of the message.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.
```

</details>

#### `IPConn.RemoteAddr`

```go
func (c *IPConn) RemoteAddr() Addr
```

RemoteAddr 返回远程网络地址。返回的 Addr 由 RemoteAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.
```

</details>

#### `IPConn.SetDeadline`

```go
func (c *IPConn) SetDeadline(t time.Time) error
```

SetDeadline 实现 Conn 的 SetDeadline 方法。

<details><summary>英文原文</summary>

```text
SetDeadline implements the Conn SetDeadline method.
```

</details>

#### `IPConn.SetReadBuffer`

```go
func (c *IPConn) SetReadBuffer(bytes int) error
```

SetReadBuffer 设置与该连接相关联的操作系统接收缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.
```

</details>

#### `IPConn.SetReadDeadline`

```go
func (c *IPConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline 实现 Conn 的 SetReadDeadline 方法。

<details><summary>英文原文</summary>

```text
SetReadDeadline implements the Conn SetReadDeadline method.
```

</details>

#### `IPConn.SetWriteBuffer`

```go
func (c *IPConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer 设置与该连接相关联的操作系统发送缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.
```

</details>

#### `IPConn.SetWriteDeadline`

```go
func (c *IPConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline 实现 Conn 的 SetWriteDeadline 方法。

<details><summary>英文原文</summary>

```text
SetWriteDeadline implements the Conn SetWriteDeadline method.
```

</details>

#### `IPConn.SyscallConn`

```go
func (c *IPConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn 返回原始网络连接。它实现 syscall.Conn 接口。

<details><summary>英文原文</summary>

```text
SyscallConn returns a raw network connection. This implements the syscall.Conn interface.
```

</details>

#### `IPConn.Write`

```go
func (c *IPConn) Write(b []byte) (int, error)
```

Write 实现 Conn 的 Write 方法。

<details><summary>英文原文</summary>

```text
Write implements the Conn Write method.
```

</details>

#### `IPConn.WriteMsgIP`

```go
func (c *IPConn) WriteMsgIP(b, oob []byte, addr *IPAddr) (n, oobn int, err error)
```

WriteMsgIP 经由 c 向 addr 写入一条消息，从 b 复制有效载荷，从 oob 复制相关联的带外数据。它返回写入的有效载荷字节数和带外数据字节数。

包 golang.org/x/net/ipv4 和 golang.org/x/net/ipv6 可用于操作 oob 中 IP 层的套接字选项。

<details><summary>英文原文</summary>

```text
WriteMsgIP writes a message to addr via c, copying the payload from b and the associated out-of-band data from oob. It returns the number of payload and out-of-band bytes written.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.
```

</details>

#### `IPConn.WriteTo`

```go
func (c *IPConn) WriteTo(b []byte, addr Addr) (int, error)
```

WriteTo 实现 PacketConn 的 WriteTo 方法。

<details><summary>英文原文</summary>

```text
WriteTo implements the PacketConn WriteTo method.
```

</details>

#### `IPConn.WriteToIP`

```go
func (c *IPConn) WriteToIP(b []byte, addr *IPAddr) (int, error)
```

WriteToIP 的行为与 IPConn.WriteTo 类似，但接受一个 IPAddr。

<details><summary>英文原文</summary>

```text
WriteToIP acts like IPConn.WriteTo but takes an IPAddr.
```

</details>

### `type IPMask`

```go
type IPMask []byte
```

IPMask 是一个位掩码，可用于为 IP 编址和路由而操作 IP 地址。

详情参见类型 IPNet 和函数 ParseCIDR。

<details><summary>英文原文</summary>

```text
An IPMask is a bitmask that can be used to manipulate IP addresses for IP addressing and routing.

See type IPNet and func ParseCIDR for details.
```

</details>

*构造与相关函数（包级，返回 `IPMask`）—— 共 2 个*

#### `CIDRMask`

```go
func CIDRMask(ones, bits int) IPMask
```

CIDRMask 返回一个 IPMask，它由 ones 个 1 位后跟 0 位构成，总长度为 bits 位。对于这种形式的掩码，CIDRMask 是 IPMask.Size 的逆运算。

<details><summary>英文原文</summary>

```text
CIDRMask returns an IPMask consisting of 'ones' 1 bits followed by 0s up to a total length of 'bits' bits. For a mask of this form, CIDRMask is the inverse of IPMask.Size.
```

</details>

#### `IPv4Mask`

```go
func IPv4Mask(a, b, c, d byte) IPMask
```

IPv4Mask 返回 IPv4 掩码 a.b.c.d 的 IP 掩码（4 字节形式）。

<details><summary>英文原文</summary>

```text
IPv4Mask returns the IP mask (in 4-byte form) of the IPv4 mask a.b.c.d.
```

</details>

#### `IPMask.Size`

```go
func (m IPMask) Size() (ones, bits int)
```

Size 返回掩码中前导 1 的个数和总位数。若掩码不是规范形式（即 1 后面跟 0），则 Size 返回 0, 0。

<details><summary>英文原文</summary>

```text
Size returns the number of leading ones and total bits in the mask. If the mask is not in the canonical form--ones followed by zeros--then Size returns 0, 0.
```

</details>

#### `IPMask.String`

```go
func (m IPMask) String() string
```

String 返回 m 的十六进制形式，不带标点。

<details><summary>英文原文</summary>

```text
String returns the hexadecimal form of m, with no punctuation.
```

</details>

### `type IPNet`

```go
type IPNet struct {
	IP   IP     // network number
	Mask IPMask // network mask
}
```

IPNet 表示一个 IP 网络。

<details><summary>英文原文</summary>

```text
An IPNet represents an IP network.
```

</details>

#### `IPNet.Contains`

```go
func (n *IPNet) Contains(ip IP) bool
```

Contains 报告该网络是否包含 ip。

<details><summary>英文原文</summary>

```text
Contains reports whether the network includes ip.
```

</details>

#### `IPNet.Network`

```go
func (n *IPNet) Network() string
```

Network 返回该地址的网络名 "ip+net"。

<details><summary>英文原文</summary>

```text
Network returns the address's network name, "ip+net".
```

</details>

#### `IPNet.String`

```go
func (n *IPNet) String() string
```

String 返回 n 的 CIDR 记法，如 "192.0.2.0/24" 或 "2001:db8::/48"，如 RFC 4632 和 RFC 4291 中所定义。若掩码不是规范形式，它返回的字符串由一个 IP 地址、后跟一个斜杠字符以及一个以十六进制形式表示且不带标点的掩码组成，如 "198.51.100.0/c000ff00"。

<details><summary>英文原文</summary>

```text
String returns the CIDR notation of n like "192.0.2.0/24" or "2001:db8::/48" as defined in RFC 4632 and RFC 4291. If the mask is not in the canonical form, it returns the string which consists of an IP address, followed by a slash character and a mask expressed as hexadecimal form with no punctuation like "198.51.100.0/c000ff00".
```

</details>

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

Interface 表示网络接口名称与索引之间的映射。它也表示网络接口设施信息。

<details><summary>英文原文</summary>

```text
Interface represents a mapping between network interface name and index. It also represents network interface facility information.
```

</details>

#### `Interface.Addrs`

```go
func (ifi *Interface) Addrs() ([]Addr, error)
```

Addrs 返回特定接口的单播接口地址列表。

<details><summary>英文原文</summary>

```text
Addrs returns a list of unicast interface addresses for a specific interface.
```

</details>

#### `Interface.MulticastAddrs`

```go
func (ifi *Interface) MulticastAddrs() ([]Addr, error)
```

MulticastAddrs 返回特定接口的组播、已加入组地址的列表。

<details><summary>英文原文</summary>

```text
MulticastAddrs returns a list of multicast, joined group addresses for a specific interface.
```

</details>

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

KeepAliveConfig 包含 TCP 保活选项。

若 Idle、Interval 或 Count 字段为零，则选用默认值。若某个字段为负，则相应的套接字层选项将保持不变。

请注意，在 Windows 10 版本 1709 之前，既不支持分别设置 Idle 和 Interval，也不支持更改 Count（通常为 10）。因此，如果你打算在这些旧版 Windows 上自定义 TCP 保活设置，建议把 Idle 和 Interval 都设为非负值，并把 Count 设为 -1。相反，若只把 Idle 和 Interval 中的一个设为非负值，另一个会被设为系统默认值；而如果你想保持它们不变，最终应把 Idle 和 Interval 都设为负值。

请注意，Solaris 及其衍生系统不支持把 Interval 设为非负值、把 Count 设为负值，反之亦然。

<details><summary>英文原文</summary>

```text
KeepAliveConfig contains TCP keep-alive options.

If the Idle, Interval, or Count fields are zero, a default value is chosen. If a field is negative, the corresponding socket-level option will be left unchanged.

Note that prior to Windows 10 version 1709, neither setting Idle and Interval separately nor changing Count (which is usually 10) is supported. Therefore, it's recommended to set both Idle and Interval to non-negative values in conjunction with a -1 for Count on those old Windows if you intend to customize the TCP keep-alive settings. By contrast, if only one of Idle and Interval is set to a non-negative value, the other will be set to the system default value, and ultimately, set both Idle and Interval to negative values if you want to leave them unchanged.

Note that Solaris and its derivatives do not support setting Interval to a non-negative value and Count to a negative value, or vice-versa.
```

</details>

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

ListenConfig 包含用于监听某个地址的选项。

<details><summary>英文原文</summary>

```text
ListenConfig contains options for listening to an address.
```

</details>

#### `ListenConfig.Listen`

```go
func (lc *ListenConfig) Listen(ctx context.Context, network, address string) (Listener, error)
```

Listen 在本地网络地址上通告。

参见函数 Listen 了解 network 和 address 参数的说明。

ctx 参数在解析要监听的地址时使用；它不影响返回的 Listener。

<details><summary>英文原文</summary>

```text
Listen announces on the local network address.

See func Listen for a description of the network and address parameters.

The ctx argument is used while resolving the address on which to listen; it does not affect the returned Listener.
```

</details>

#### `ListenConfig.ListenPacket`

```go
func (lc *ListenConfig) ListenPacket(ctx context.Context, network, address string) (PacketConn, error)
```

ListenPacket 在本地网络地址上通告。

参见函数 ListenPacket 了解 network 和 address 参数的说明。

ctx 参数在解析要监听的地址时使用；它不影响返回的 PacketConn。

<details><summary>英文原文</summary>

```text
ListenPacket announces on the local network address.

See func ListenPacket for a description of the network and address parameters.

The ctx argument is used while resolving the address on which to listen; it does not affect the returned PacketConn.
```

</details>

#### `ListenConfig.MultipathTCP`

```go
func (lc *ListenConfig) MultipathTCP() bool
```

MultipathTCP 报告是否会使用 MPTCP。

该方法不检查操作系统是否支持 MPTCP。

<details><summary>英文原文</summary>

```text
MultipathTCP reports whether MPTCP will be used.

This method doesn't check if MPTCP is supported by the operating system or not.
```

</details>

#### `ListenConfig.SetMultipathTCP`

```go
func (lc *ListenConfig) SetMultipathTCP(use bool)
```

SetMultipathTCP 指示 Listen 方法在操作系统支持时使用或不使用 MPTCP。该方法会覆盖系统默认值以及 GODEBUG=multipathtcp=... 设置（若有）。

若主机上 MPTCP 不可用或客户端不支持 MPTCP，Listen 方法将回退到 TCP。

<details><summary>英文原文</summary>

```text
SetMultipathTCP directs the Listen method to use, or not use, MPTCP, if supported by the operating system. This method overrides the system default and the GODEBUG=multipathtcp=... setting if any.

If MPTCP is not available on the host or not supported by the client, the Listen method will fall back to TCP.
```

</details>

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

Listener 是面向流协议的通用网络监听器。

多个 goroutine 可以同时调用 Listener 上的方法。

<details><summary>英文原文</summary>

```text
A Listener is a generic network listener for stream-oriented protocols.

Multiple goroutines may invoke methods on a Listener simultaneously.
```

</details>

### `type MX`

```go
type MX struct {
	Host string
	Pref uint16
}
```

MX 表示单条 DNS MX 记录。

<details><summary>英文原文</summary>

```text
An MX represents a single DNS MX record.
```

</details>

### `type NS`

```go
type NS struct {
	Host string
}
```

NS 表示单条 DNS NS 记录。

<details><summary>英文原文</summary>

```text
An NS represents a single DNS NS record.
```

</details>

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

OpError 是 net 包中函数通常返回的错误类型。它描述某个错误的操作、网络类型和地址。

<details><summary>英文原文</summary>

```text
OpError is the error type usually returned by functions in the net package. It describes the operation, network type, and address of an error.
```

</details>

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

PacketConn 是通用的面向数据包的网络连接。

多个 goroutine 可以同时调用 PacketConn 上的方法。

<details><summary>英文原文</summary>

```text
PacketConn is a generic packet-oriented network connection.

Multiple goroutines may invoke methods on a PacketConn simultaneously.
```

</details>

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

ParseError 是字面量网络地址解析器的错误类型。

<details><summary>英文原文</summary>

```text
A ParseError is the error type of literal network address parsers.
```

</details>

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

Resolver 查找名称和数字。

nil 的 *Resolver 等价于零值 Resolver。

<details><summary>英文原文</summary>

```text
A Resolver looks up names and numbers.

A nil *Resolver is equivalent to a zero Resolver.
```

</details>

#### `Resolver.LookupAddr`

```go
func (r *Resolver) LookupAddr(ctx context.Context, addr string) ([]string, error)
```

LookupAddr 对给定地址执行反向查找，返回映射到该地址的名称列表。

返回的名称会被校验为格式正确的表示格式域名。若响应中包含无效名称，这些记录会被过滤掉，并会连同其余结果（如果有）一起返回一个错误。

<details><summary>英文原文</summary>

```text
LookupAddr performs a reverse lookup for the given address, returning a list of names mapping to that address.

The returned names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.
```

</details>

#### `Resolver.LookupCNAME`

```go
func (r *Resolver) LookupCNAME(ctx context.Context, host string) (string, error)
```

LookupCNAME 返回给定主机的规范名称。不关心规范名称的调用方可以直接调用 LookupHost 或 LookupIP；两者都会在查找过程中解析规范名称。

规范名称是跟随零条或多条 CNAME 记录之后得到的最终名称。只要 host 能解析到地址记录，即使 host 不含 DNS "CNAME" 记录，LookupCNAME 也不会返回错误。

返回的规范名称会被校验为格式正确的表示格式域名。

<details><summary>英文原文</summary>

```text
LookupCNAME returns the canonical name for the given host. Callers that do not care about the canonical name can call LookupHost or LookupIP directly; both take care of resolving the canonical name as part of the lookup.

A canonical name is the final name after following zero or more CNAME records. LookupCNAME does not return an error if host does not contain DNS "CNAME" records, as long as host resolves to address records.

The returned canonical name is validated to be a properly formatted presentation-format domain name.
```

</details>

#### `Resolver.LookupHost`

```go
func (r *Resolver) LookupHost(ctx context.Context, host string) (addrs []string, err error)
```

LookupHost 使用本地解析器查找给定的 host。它返回该主机地址的切片。

<details><summary>英文原文</summary>

```text
LookupHost looks up the given host using the local resolver. It returns a slice of that host's addresses.
```

</details>

#### `Resolver.LookupIP`

```go
func (r *Resolver) LookupIP(ctx context.Context, network, host string) ([]IP, error)
```

LookupIP 使用本地解析器针对给定的 network 查找 host。它返回该主机的、类型由 network 指定的 IP 地址切片。network 必须是 "ip"、"ip4" 或 "ip6" 之一。

<details><summary>英文原文</summary>

```text
LookupIP looks up host for the given network using the local resolver. It returns a slice of that host's IP addresses of the type specified by network. network must be one of "ip", "ip4" or "ip6".
```

</details>

#### `Resolver.LookupIPAddr`

```go
func (r *Resolver) LookupIPAddr(ctx context.Context, host string) ([]IPAddr, error)
```

LookupIPAddr 使用本地解析器查找 host。它返回该主机的 IPv4 和 IPv6 地址切片。

<details><summary>英文原文</summary>

```text
LookupIPAddr looks up host using the local resolver. It returns a slice of that host's IPv4 and IPv6 addresses.
```

</details>

#### `Resolver.LookupMX`

```go
func (r *Resolver) LookupMX(ctx context.Context, name string) ([]*MX, error)
```

LookupMX 返回给定域名的 DNS MX 记录，按优先级排序。

返回的邮件服务器名称会被校验为格式正确的表示格式域名或数字 IP 地址。若响应中包含无效名称，这些记录会被过滤掉，并会连同其余结果（如果有）一起返回一个错误。

<details><summary>英文原文</summary>

```text
LookupMX returns the DNS MX records for the given domain name sorted by preference.

The returned mail server names are validated to be properly formatted presentation-format domain names, or numeric IP addresses. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.
```

</details>

#### `Resolver.LookupNS`

```go
func (r *Resolver) LookupNS(ctx context.Context, name string) ([]*NS, error)
```

LookupNS 返回给定域名的 DNS NS 记录。

返回的名称服务器名称会被校验为格式正确的表示格式域名。若响应中包含无效名称，这些记录会被过滤掉，并会连同其余结果（如果有）一起返回一个错误。

<details><summary>英文原文</summary>

```text
LookupNS returns the DNS NS records for the given domain name.

The returned name server names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.
```

</details>

#### `Resolver.LookupNetIP`

```go
func (r *Resolver) LookupNetIP(ctx context.Context, network, host string) ([]netip.Addr, error)
```

LookupNetIP 使用本地解析器查找 host。它返回该主机的、类型由 network 指定的 IP 地址切片。network 必须是 "ip"、"ip4" 或 "ip6" 之一。

<details><summary>英文原文</summary>

```text
LookupNetIP looks up host using the local resolver. It returns a slice of that host's IP addresses of the type specified by network. The network must be one of "ip", "ip4" or "ip6".
```

</details>

#### `Resolver.LookupPort`

```go
func (r *Resolver) LookupPort(ctx context.Context, network, service string) (port int, err error)
```

LookupPort 查找给定的 network 和 service 对应的端口。

network 必须是 "tcp"、"tcp4"、"tcp6"、"udp"、"udp4"、"udp6" 或 "ip" 之一。

<details><summary>英文原文</summary>

```text
LookupPort looks up the port for the given network and service.

The network must be one of "tcp", "tcp4", "tcp6", "udp", "udp4", "udp6" or "ip".
```

</details>

#### `Resolver.LookupSRV`

```go
func (r *Resolver) LookupSRV(ctx context.Context, service, proto, name string) (string, []*SRV, error)
```

LookupSRV 尝试解析针对给定 service、protocol 和域名的 SRV 查询。proto 为 "tcp" 或 "udp"。返回的记录按优先级排序，并在同一优先级内按权重随机化。

LookupSRV 按照 RFC 2782 构造要查找的 DNS 名称。也就是说，它查找 _service._proto.name。为兼顾以非标准名称发布 SRV 记录的服务，若 service 和 proto 均为空字符串，LookupSRV 会直接查找 name。

返回的 cname 是第一条 SRV 应答记录中的所有者名称，它通常是所构造的 DNS 名称（_service._proto.name），但如果 CNAME 记录把查询重定向到另一个名称，则可能不同。

返回的服务名会被校验为格式正确的表示格式域名。若响应中包含无效名称，这些记录会被过滤掉，并会连同其余结果（如果有）一起返回一个错误。

<details><summary>英文原文</summary>

```text
LookupSRV tries to resolve an SRV query of the given service, protocol, and domain name. The proto is "tcp" or "udp". The returned records are sorted by priority and randomized by weight within a priority.

LookupSRV constructs the DNS name to look up following RFC 2782. That is, it looks up _service._proto.name. To accommodate services publishing SRV records under non-standard names, if both service and proto are empty strings, LookupSRV looks up name directly.

The returned cname is the owner name from the first SRV answer record, which is typically the constructed DNS name (_service._proto.name) but may differ if CNAME records redirect the query to another name.

The returned service names are validated to be properly formatted presentation-format domain names. If the response contains invalid names, those records are filtered out and an error will be returned alongside the remaining results, if any.
```

</details>

#### `Resolver.LookupTXT`

```go
func (r *Resolver) LookupTXT(ctx context.Context, name string) ([]string, error)
```

LookupTXT 返回给定域名的 DNS TXT 记录。

若一条 DNS TXT 记录中存有多个字符串，它们会被拼接为单个字符串。

<details><summary>英文原文</summary>

```text
LookupTXT returns the DNS TXT records for the given domain name.

If a DNS TXT record holds multiple strings, they are concatenated as a single string.
```

</details>

### `type SRV`

```go
type SRV struct {
	Target   string
	Port     uint16
	Priority uint16
	Weight   uint16
}
```

SRV 表示单条 DNS SRV 记录。

<details><summary>英文原文</summary>

```text
An SRV represents a single DNS SRV record.
```

</details>

### `type TCPAddr`

```go
type TCPAddr struct {
	IP   IP
	Port int
	Zone string // IPv6 scoped addressing zone
}
```

TCPAddr 表示 TCP 端点的地址。

<details><summary>英文原文</summary>

```text
TCPAddr represents the address of a TCP end point.
```

</details>

*构造与相关函数（包级，返回 `TCPAddr`）—— 共 1 个*

#### `TCPAddrFromAddrPort`

```go
func TCPAddrFromAddrPort(addr netip.AddrPort) *TCPAddr
```

TCPAddrFromAddrPort 把 addr 作为 TCPAddr 返回。若 addr.IsValid() 为 false，则返回的 TCPAddr 会包含 nil 的 IP 字段，表示一个与地址族无关的未指定地址。

<details><summary>英文原文</summary>

```text
TCPAddrFromAddrPort returns addr as a TCPAddr. If addr.IsValid() is false, then the returned TCPAddr will contain a nil IP field, indicating an address family-agnostic unspecified address.
```

</details>

#### `TCPAddr.AddrPort`

```go
func (a *TCPAddr) AddrPort() netip.AddrPort
```

AddrPort 把 TCPAddr a 作为 netip.AddrPort 返回。

若 a.Port 无法放入 uint16，它会被静默截断。

若 a 为 nil，则返回零值。

<details><summary>英文原文</summary>

```text
AddrPort returns the TCPAddr a as a netip.AddrPort.

If a.Port does not fit in a uint16, it's silently truncated.

If a is nil, a zero value is returned.
```

</details>

#### `TCPAddr.Network`

```go
func (a *TCPAddr) Network() string
```

Network 返回该地址的网络名，即 "tcp"。

<details><summary>英文原文</summary>

```text
Network returns the address's network name, "tcp".
```

</details>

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

TCPConn 是用于 TCP 网络连接的 Conn 接口的一种实现。

<details><summary>英文原文</summary>

```text
TCPConn is an implementation of the Conn interface for TCP network connections.
```

</details>

#### `TCPConn.Close`

```go
func (c *TCPConn) Close() error
```

Close 关闭连接。

<details><summary>英文原文</summary>

```text
Close closes the connection.
```

</details>

#### `TCPConn.CloseRead`

```go
func (c *TCPConn) CloseRead() error
```

CloseRead 关闭 TCP 连接的读取端。大多数调用方只需使用 Close 即可。

<details><summary>英文原文</summary>

```text
CloseRead shuts down the reading side of the TCP connection. Most callers should just use Close.
```

</details>

#### `TCPConn.CloseWrite`

```go
func (c *TCPConn) CloseWrite() error
```

CloseWrite 关闭 TCP 连接的写入端。大多数调用方只需使用 Close 即可。

<details><summary>英文原文</summary>

```text
CloseWrite shuts down the writing side of the TCP connection. Most callers should just use Close.
```

</details>

#### `TCPConn.File`

```go
func (c *TCPConn) File() (f *os.File, err error)
```

File 返回底层 os.File 的副本。使用完毕后，关闭 f 是调用方的责任。关闭 c 不影响 f，关闭 f 也不影响 c。

返回的 os.File 的文件描述符与该连接的不同。通过这个副本尝试改变原对象的属性，可能产生预期效果，也可能不会。

在 Windows 上，返回的 os.File 的文件描述符无法在其他进程中使用。

<details><summary>英文原文</summary>

```text
File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.
```

</details>

#### `TCPConn.LocalAddr`

```go
func (c *TCPConn) LocalAddr() Addr
```

LocalAddr 返回本地网络地址。返回的 Addr 由 LocalAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.
```

</details>

#### `TCPConn.MultipathTCP`

```go
func (c *TCPConn) MultipathTCP() (bool, error)
```

MultipathTCP 报告当前连接是否正在使用 MPTCP。

若主机、对端不支持 Multipath TCP，或被中间设备有意 / 无意过滤掉，则会回退到 TCP。该方法会尽力检查 MPTCP 是否仍在使用。

在 Linux 上，内核 >= v5.16 时会校验更多条件，从而改善结果。

<details><summary>英文原文</summary>

```text
MultipathTCP reports whether the ongoing connection is using MPTCP.

If Multipath TCP is not supported by the host, by the other peer or intentionally / accidentally filtered out by a device in between, a fallback to TCP will be done. This method does its best to check if MPTCP is still being used or not.

On Linux, more conditions are verified on kernels >= v5.16, improving the results.
```

</details>

#### `TCPConn.Read`

```go
func (c *TCPConn) Read(b []byte) (int, error)
```

Read 实现 Conn 的 Read 方法。

<details><summary>英文原文</summary>

```text
Read implements the Conn Read method.
```

</details>

#### `TCPConn.ReadFrom`

```go
func (c *TCPConn) ReadFrom(r io.Reader) (int64, error)
```

ReadFrom 实现 io.ReaderFrom 的 ReadFrom 方法。

<details><summary>英文原文</summary>

```text
ReadFrom implements the io.ReaderFrom ReadFrom method.
```

</details>

#### `TCPConn.RemoteAddr`

```go
func (c *TCPConn) RemoteAddr() Addr
```

RemoteAddr 返回远端网络地址。返回的 Addr 由 RemoteAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.
```

</details>

#### `TCPConn.SetDeadline`

```go
func (c *TCPConn) SetDeadline(t time.Time) error
```

SetDeadline 实现 Conn 的 SetDeadline 方法。

<details><summary>英文原文</summary>

```text
SetDeadline implements the Conn SetDeadline method.
```

</details>

#### `TCPConn.SetKeepAlive`

```go
func (c *TCPConn) SetKeepAlive(keepalive bool) error
```

SetKeepAlive 设置操作系统是否应在该连接上发送保活消息。

<details><summary>英文原文</summary>

```text
SetKeepAlive sets whether the operating system should send keep-alive messages on the connection.
```

</details>

#### `TCPConn.SetKeepAliveConfig`

```go
func (c *TCPConn) SetKeepAliveConfig(config KeepAliveConfig) error
```

SetKeepAliveConfig 配置由操作系统发送的保活消息。

<details><summary>英文原文</summary>

```text
SetKeepAliveConfig configures keep-alive messages sent by the operating system.
```

</details>

#### `TCPConn.SetKeepAlivePeriod`

```go
func (c *TCPConn) SetKeepAlivePeriod(d time.Duration) error
```

SetKeepAlivePeriod 设置 TCP 开始发送保活探测之前，连接需要保持空闲的时长。

请注意，在早于 Windows 10 版本 1709 的 Windows 上调用此方法，会把 KeepAliveInterval 重置为系统默认值，通常为 1 秒。

<details><summary>英文原文</summary>

```text
SetKeepAlivePeriod sets the duration the connection needs to remain idle before TCP starts sending keepalive probes.

Note that calling this method on Windows prior to Windows 10 version 1709 will reset the KeepAliveInterval to the default system value, which is normally 1 second.
```

</details>

#### `TCPConn.SetLinger`

```go
func (c *TCPConn) SetLinger(sec int) error
```

SetLinger 设置对于仍有数据等待发送或等待确认的连接，Close 的行为。

若 sec < 0（默认值），操作系统会在后台把数据发送完。

若 sec == 0，操作系统会丢弃所有未发送或未确认的数据。

若 sec > 0，数据会像 sec < 0 时那样在后台发送。在包括 Linux 在内的某些操作系统上，这可能导致 Close 阻塞，直到所有数据都发送完或被丢弃。在某些操作系统上，经过 sec 秒后，任何仍未发送的数据都可能被丢弃。

<details><summary>英文原文</summary>

```text
SetLinger sets the behavior of Close on a connection which still has data waiting to be sent or to be acknowledged.

If sec < 0 (the default), the operating system finishes sending the data in the background.

If sec == 0, the operating system discards any unsent or unacknowledged data.

If sec > 0, the data is sent in the background as with sec < 0. On some operating systems including Linux, this may cause Close to block until all data has been sent or discarded. On some operating systems after sec seconds have elapsed any remaining unsent data may be discarded.
```

</details>

#### `TCPConn.SetNoDelay`

```go
func (c *TCPConn) SetNoDelay(noDelay bool) error
```

SetNoDelay 控制操作系统是否应延迟数据包传输，以期发送更少的数据包（Nagle 算法）。默认值为 true（不延迟），这意味着数据在 Write 之后会尽快发送。

<details><summary>英文原文</summary>

```text
SetNoDelay controls whether the operating system should delay packet transmission in hopes of sending fewer packets (Nagle's algorithm). The default is true (no delay), meaning that data is sent as soon as possible after a Write.
```

</details>

#### `TCPConn.SetReadBuffer`

```go
func (c *TCPConn) SetReadBuffer(bytes int) error
```

SetReadBuffer 设置与该连接关联的操作系统接收缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.
```

</details>

#### `TCPConn.SetReadDeadline`

```go
func (c *TCPConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline 实现 Conn 的 SetReadDeadline 方法。

<details><summary>英文原文</summary>

```text
SetReadDeadline implements the Conn SetReadDeadline method.
```

</details>

#### `TCPConn.SetWriteBuffer`

```go
func (c *TCPConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer 设置与该连接关联的操作系统发送缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.
```

</details>

#### `TCPConn.SetWriteDeadline`

```go
func (c *TCPConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline 实现 Conn 的 SetWriteDeadline 方法。

<details><summary>英文原文</summary>

```text
SetWriteDeadline implements the Conn SetWriteDeadline method.
```

</details>

#### `TCPConn.SyscallConn`

```go
func (c *TCPConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn 返回原始网络连接。它实现 syscall.Conn 接口。

<details><summary>英文原文</summary>

```text
SyscallConn returns a raw network connection. This implements the syscall.Conn interface.
```

</details>

#### `TCPConn.Write`

```go
func (c *TCPConn) Write(b []byte) (int, error)
```

Write 实现 Conn 的 Write 方法。

<details><summary>英文原文</summary>

```text
Write implements the Conn Write method.
```

</details>

#### `TCPConn.WriteTo`

```go
func (c *TCPConn) WriteTo(w io.Writer) (int64, error)
```

WriteTo 实现 io.WriterTo 的 WriteTo 方法。

<details><summary>英文原文</summary>

```text
WriteTo implements the io.WriterTo WriteTo method.
```

</details>

### `type TCPListener`

```go
type TCPListener struct {
	// Has unexported fields.
}
```

TCPListener 是一个 TCP 网络监听器。客户端通常应使用 Listener 类型的变量，而不是假定使用 TCP。

<details><summary>英文原文</summary>

```text
TCPListener is a TCP network listener. Clients should typically use variables of type Listener instead of assuming TCP.
```

</details>

#### `TCPListener.Accept`

```go
func (l *TCPListener) Accept() (Conn, error)
```

Accept 实现 Listener 接口中的 Accept 方法；它等待下一次调用并返回一个通用的 Conn。

<details><summary>英文原文</summary>

```text
Accept implements the Accept method in the Listener interface; it waits for the next call and returns a generic Conn.
```

</details>

#### `TCPListener.AcceptTCP`

```go
func (l *TCPListener) AcceptTCP() (*TCPConn, error)
```

AcceptTCP 接受下一个到来的调用并返回新的连接。

<details><summary>英文原文</summary>

```text
AcceptTCP accepts the next incoming call and returns the new connection.
```

</details>

#### `TCPListener.Addr`

```go
func (l *TCPListener) Addr() Addr
```

Addr 返回监听器的网络地址，即一个 *TCPAddr。返回的 Addr 由 Addr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
Addr returns the listener's network address, a *TCPAddr. The Addr returned is shared by all invocations of Addr, so do not modify it.
```

</details>

#### `TCPListener.Close`

```go
func (l *TCPListener) Close() error
```

Close 停止在 TCP 地址上监听。已 Accept 的连接不会被关闭。

<details><summary>英文原文</summary>

```text
Close stops listening on the TCP address. Already Accepted connections are not closed.
```

</details>

#### `TCPListener.File`

```go
func (l *TCPListener) File() (f *os.File, err error)
```

File 返回底层 os.File 的一个副本。使用完毕后关闭 f 是调用方的责任。关闭 l 不会影响 f，关闭 f 也不会影响 l。

返回的 os.File 的文件描述符与连接的不同。试图通过这个副本来更改原件的属性，可能产生也可能不产生预期的效果。

在 Windows 上，返回的 os.File 的文件描述符不能在其他进程中使用。

<details><summary>英文原文</summary>

```text
File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing l does not affect f, and closing f does not affect l.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.
```

</details>

#### `TCPListener.SetDeadline`

```go
func (l *TCPListener) SetDeadline(t time.Time) error
```

SetDeadline 设置与监听器关联的截止时间。零值时间会禁用截止时间。

<details><summary>英文原文</summary>

```text
SetDeadline sets the deadline associated with the listener. A zero time value disables the deadline.
```

</details>

#### `TCPListener.SyscallConn`

```go
func (l *TCPListener) SyscallConn() (syscall.RawConn, error)
```

SyscallConn 返回一个原始网络连接。这实现了 syscall.Conn 接口。

返回的 RawConn 只支持调用 Control。Read 和 Write 会返回错误。

<details><summary>英文原文</summary>

```text
SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

The returned RawConn only supports calling Control. Read and Write return an error.
```

</details>

### `type UDPAddr`

```go
type UDPAddr struct {
	IP   IP
	Port int
	Zone string // IPv6 scoped addressing zone
}
```

UDPAddr 表示一个 UDP 端点的地址。

<details><summary>英文原文</summary>

```text
UDPAddr represents the address of a UDP end point.
```

</details>

*构造与相关函数（包级，返回 `UDPAddr`）—— 共 1 个*

#### `UDPAddrFromAddrPort`

```go
func UDPAddrFromAddrPort(addr netip.AddrPort) *UDPAddr
```

UDPAddrFromAddrPort 把 addr 作为 UDPAddr 返回。若 addr.IsValid() 为 false，则返回的 UDPAddr 会包含一个 nil 的 IP 字段，表示一个与地址族无关的未指定地址。

<details><summary>英文原文</summary>

```text
UDPAddrFromAddrPort returns addr as a UDPAddr. If addr.IsValid() is false, then the returned UDPAddr will contain a nil IP field, indicating an address family-agnostic unspecified address.
```

</details>

#### `UDPAddr.AddrPort`

```go
func (a *UDPAddr) AddrPort() netip.AddrPort
```

AddrPort 把 UDPAddr a 作为 netip.AddrPort 返回。

若 a.Port 无法放入 uint16，它会被静默截断。

若 a 为 nil，则返回零值。

<details><summary>英文原文</summary>

```text
AddrPort returns the UDPAddr a as a netip.AddrPort.

If a.Port does not fit in a uint16, it's silently truncated.

If a is nil, a zero value is returned.
```

</details>

#### `UDPAddr.Network`

```go
func (a *UDPAddr) Network() string
```

Network 返回该地址的网络名，"udp"。

<details><summary>英文原文</summary>

```text
Network returns the address's network name, "udp".
```

</details>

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

UDPConn 是用于 UDP 网络连接的 Conn 和 PacketConn 接口的实现。

<details><summary>英文原文</summary>

```text
UDPConn is the implementation of the Conn and PacketConn interfaces for UDP network connections.
```

</details>

#### `UDPConn.Close`

```go
func (c *UDPConn) Close() error
```

Close 关闭连接。

<details><summary>英文原文</summary>

```text
Close closes the connection.
```

</details>

#### `UDPConn.File`

```go
func (c *UDPConn) File() (f *os.File, err error)
```

File 返回底层 os.File 的一个副本。使用完毕后关闭 f 是调用方的责任。关闭 c 不会影响 f，关闭 f 也不会影响 c。

返回的 os.File 的文件描述符与连接的不同。试图通过这个副本来更改原件的属性，可能产生也可能不产生预期的效果。

在 Windows 上，返回的 os.File 的文件描述符不能在其他进程中使用。

<details><summary>英文原文</summary>

```text
File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.
```

</details>

#### `UDPConn.LocalAddr`

```go
func (c *UDPConn) LocalAddr() Addr
```

LocalAddr 返回本地网络地址。返回的 Addr 由 LocalAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.
```

</details>

#### `UDPConn.Read`

```go
func (c *UDPConn) Read(b []byte) (int, error)
```

Read 实现 Conn 的 Read 方法。

<details><summary>英文原文</summary>

```text
Read implements the Conn Read method.
```

</details>

#### `UDPConn.ReadFrom`

```go
func (c *UDPConn) ReadFrom(b []byte) (int, Addr, error)
```

ReadFrom 实现 PacketConn 的 ReadFrom 方法。

<details><summary>英文原文</summary>

```text
ReadFrom implements the PacketConn ReadFrom method.
```

</details>

#### `UDPConn.ReadFromUDP`

```go
func (c *UDPConn) ReadFromUDP(b []byte) (n int, addr *UDPAddr, err error)
```

ReadFromUDP 的行为类似 UDPConn.ReadFrom，但返回一个 UDPAddr。

<details><summary>英文原文</summary>

```text
ReadFromUDP acts like UDPConn.ReadFrom but returns a UDPAddr.
```

</details>

#### `UDPConn.ReadFromUDPAddrPort`

```go
func (c *UDPConn) ReadFromUDPAddrPort(b []byte) (n int, addr netip.AddrPort, err error)
```

ReadFromUDPAddrPort 的行为类似 ReadFrom，但返回一个 netip.AddrPort。

若 c 绑定到未指定地址，返回的 netip.AddrPort 的地址可能是 IPv4 映射的 IPv6 地址。使用 netip.Addr.Unmap 可获取不含 IPv6 前缀的地址。

<details><summary>英文原文</summary>

```text
ReadFromUDPAddrPort acts like ReadFrom but returns a netip.AddrPort.

If c is bound to an unspecified address, the returned netip.AddrPort's address might be an IPv4-mapped IPv6 address. Use netip.Addr.Unmap to get the address without the IPv6 prefix.
```

</details>

#### `UDPConn.ReadMsgUDP`

```go
func (c *UDPConn) ReadMsgUDP(b, oob []byte) (n, oobn, flags int, addr *UDPAddr, err error)
```

ReadMsgUDP 从 c 读取一条消息，把有效载荷复制进 b，把关联的带外数据复制进 oob。它返回复制进 b 的字节数、复制进 oob 的字节数、在该消息上设置的标志以及该消息的源地址。

包 golang.org/x/net/ipv4 和 golang.org/x/net/ipv6 可用于操作 oob 中的 IP 级套接字选项。

<details><summary>英文原文</summary>

```text
ReadMsgUDP reads a message from c, copying the payload into b and the associated out-of-band data into oob. It returns the number of bytes copied into b, the number of bytes copied into oob, the flags that were set on the message and the source address of the message.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.
```

</details>

#### `UDPConn.ReadMsgUDPAddrPort`

```go
func (c *UDPConn) ReadMsgUDPAddrPort(b, oob []byte) (n, oobn, flags int, addr netip.AddrPort, err error)
```

ReadMsgUDPAddrPort 类似 UDPConn.ReadMsgUDP，但返回 netip.AddrPort 而不是 UDPAddr。

<details><summary>英文原文</summary>

```text
ReadMsgUDPAddrPort is like UDPConn.ReadMsgUDP but returns an netip.AddrPort instead of a UDPAddr.
```

</details>

#### `UDPConn.RemoteAddr`

```go
func (c *UDPConn) RemoteAddr() Addr
```

RemoteAddr 返回远程网络地址。返回的 Addr 由 RemoteAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.
```

</details>

#### `UDPConn.SetDeadline`

```go
func (c *UDPConn) SetDeadline(t time.Time) error
```

SetDeadline 实现 Conn 的 SetDeadline 方法。

<details><summary>英文原文</summary>

```text
SetDeadline implements the Conn SetDeadline method.
```

</details>

#### `UDPConn.SetReadBuffer`

```go
func (c *UDPConn) SetReadBuffer(bytes int) error
```

SetReadBuffer 设置与该连接关联的操作系统接收缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.
```

</details>

#### `UDPConn.SetReadDeadline`

```go
func (c *UDPConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline 实现 Conn 的 SetReadDeadline 方法。

<details><summary>英文原文</summary>

```text
SetReadDeadline implements the Conn SetReadDeadline method.
```

</details>

#### `UDPConn.SetWriteBuffer`

```go
func (c *UDPConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer 设置与该连接关联的操作系统发送缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.
```

</details>

#### `UDPConn.SetWriteDeadline`

```go
func (c *UDPConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline 实现 Conn 的 SetWriteDeadline 方法。

<details><summary>英文原文</summary>

```text
SetWriteDeadline implements the Conn SetWriteDeadline method.
```

</details>

#### `UDPConn.SyscallConn`

```go
func (c *UDPConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn 返回一个原始网络连接。这实现了 syscall.Conn 接口。

<details><summary>英文原文</summary>

```text
SyscallConn returns a raw network connection. This implements the syscall.Conn interface.
```

</details>

#### `UDPConn.Write`

```go
func (c *UDPConn) Write(b []byte) (int, error)
```

Write 实现 Conn 的 Write 方法。

<details><summary>英文原文</summary>

```text
Write implements the Conn Write method.
```

</details>

#### `UDPConn.WriteMsgUDP`

```go
func (c *UDPConn) WriteMsgUDP(b, oob []byte, addr *UDPAddr) (n, oobn int, err error)
```

WriteMsgUDP 在 c 未连接时通过 c 向 addr 写入一条消息，在 c 已连接时写入 c 的远程地址（此时 addr 必须为 nil）。有效载荷从 b 复制，关联的带外数据从 oob 复制。它返回写入的有效载荷字节数和带外字节数。

包 golang.org/x/net/ipv4 和 golang.org/x/net/ipv6 可用于操作 oob 中的 IP 级套接字选项。

<details><summary>英文原文</summary>

```text
WriteMsgUDP writes a message to addr via c if c isn't connected, or to c's remote address if c is connected (in which case addr must be nil). The payload is copied from b and the associated out-of-band data is copied from oob. It returns the number of payload and out-of-band bytes written.

The packages golang.org/x/net/ipv4 and golang.org/x/net/ipv6 can be used to manipulate IP-level socket options in oob.
```

</details>

#### `UDPConn.WriteMsgUDPAddrPort`

```go
func (c *UDPConn) WriteMsgUDPAddrPort(b, oob []byte, addr netip.AddrPort) (n, oobn int, err error)
```

WriteMsgUDPAddrPort 类似 UDPConn.WriteMsgUDP，但接收 netip.AddrPort 而不是 UDPAddr。

<details><summary>英文原文</summary>

```text
WriteMsgUDPAddrPort is like UDPConn.WriteMsgUDP but takes a netip.AddrPort instead of a UDPAddr.
```

</details>

#### `UDPConn.WriteTo`

```go
func (c *UDPConn) WriteTo(b []byte, addr Addr) (int, error)
```

WriteTo 实现 PacketConn 的 WriteTo 方法。

<details><summary>英文原文</summary>

```text
WriteTo implements the PacketConn WriteTo method.
```

</details>

#### `UDPConn.WriteToUDP`

```go
func (c *UDPConn) WriteToUDP(b []byte, addr *UDPAddr) (int, error)
```

WriteToUDP 的行为类似 UDPConn.WriteTo，但接收一个 UDPAddr。

<details><summary>英文原文</summary>

```text
WriteToUDP acts like UDPConn.WriteTo but takes a UDPAddr.
```

</details>

#### `UDPConn.WriteToUDPAddrPort`

```go
func (c *UDPConn) WriteToUDPAddrPort(b []byte, addr netip.AddrPort) (int, error)
```

WriteToUDPAddrPort 的行为类似 UDPConn.WriteTo，但接收一个 netip.AddrPort。

<details><summary>英文原文</summary>

```text
WriteToUDPAddrPort acts like UDPConn.WriteTo but takes a netip.AddrPort.
```

</details>

### `type UnixAddr`

```go
type UnixAddr struct {
	Name string
	Net  string
}
```

UnixAddr 表示一个 Unix 域套接字端点的地址。

在 Linux 上，以 "@" 开头的 Name 表示抽象套接字地址：当该地址被传递给内核时，"@" 会被转换为一个 NUL 字节，使套接字位于抽象命名空间而不是文件系统中。抽象套接字是 Linux 特有的功能；在其他平台上，以 "@" 开头的 Name 会被当作字面量的文件系统路径处理。

<details><summary>英文原文</summary>

```text
UnixAddr represents the address of a Unix domain socket end point.

On Linux, a Name beginning with "@" denotes an abstract socket address: the "@" is translated to a NUL byte when the address is passed to the kernel, placing the socket in the abstract namespace rather than the filesystem. Abstract sockets are a Linux-specific feature; on other platforms, a Name beginning with "@" is treated as a literal filesystem path.
```

</details>

#### `UnixAddr.Network`

```go
func (a *UnixAddr) Network() string
```

Network 返回该地址的网络名，"unix"、"unixgram" 或 "unixpacket"。

<details><summary>英文原文</summary>

```text
Network returns the address's network name, "unix", "unixgram" or "unixpacket".
```

</details>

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

UnixConn 是用于连接 Unix 域套接字的 Conn 接口的一种实现。

<details><summary>英文原文</summary>

```text
UnixConn is an implementation of the Conn interface for connections to Unix domain sockets.
```

</details>

#### `UnixConn.Close`

```go
func (c *UnixConn) Close() error
```

Close 关闭连接。

<details><summary>英文原文</summary>

```text
Close closes the connection.
```

</details>

#### `UnixConn.CloseRead`

```go
func (c *UnixConn) CloseRead() error
```

CloseRead 关闭 Unix 域连接的读取侧。大多数调用方应直接使用 UnixConn.Close。

<details><summary>英文原文</summary>

```text
CloseRead shuts down the reading side of the Unix domain connection. Most callers should just use UnixConn.Close.
```

</details>

#### `UnixConn.CloseWrite`

```go
func (c *UnixConn) CloseWrite() error
```

CloseWrite 关闭 Unix 域连接的写入侧。大多数调用方应直接使用 UnixConn.Close。

<details><summary>英文原文</summary>

```text
CloseWrite shuts down the writing side of the Unix domain connection. Most callers should just use UnixConn.Close.
```

</details>

#### `UnixConn.File`

```go
func (c *UnixConn) File() (f *os.File, err error)
```

File 返回底层 os.File 的一个副本。使用完毕后关闭 f 是调用方的责任。关闭 c 不会影响 f，关闭 f 也不会影响 c。

返回的 os.File 的文件描述符与连接的不同。试图通过这个副本来更改原件的属性，可能产生也可能不产生预期的效果。

在 Windows 上，返回的 os.File 的文件描述符不能在其他进程中使用。

<details><summary>英文原文</summary>

```text
File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing c does not affect f, and closing f does not affect c.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.
```

</details>

#### `UnixConn.LocalAddr`

```go
func (c *UnixConn) LocalAddr() Addr
```

LocalAddr 返回本地网络地址。返回的 Addr 由 LocalAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
LocalAddr returns the local network address. The Addr returned is shared by all invocations of LocalAddr, so do not modify it.
```

</details>

#### `UnixConn.Read`

```go
func (c *UnixConn) Read(b []byte) (int, error)
```

Read 实现 Conn 的 Read 方法。

<details><summary>英文原文</summary>

```text
Read implements the Conn Read method.
```

</details>

#### `UnixConn.ReadFrom`

```go
func (c *UnixConn) ReadFrom(b []byte) (int, Addr, error)
```

ReadFrom 实现 PacketConn.ReadFrom 方法。

<details><summary>英文原文</summary>

```text
ReadFrom implements the PacketConn.ReadFrom method.
```

</details>

#### `UnixConn.ReadFromUnix`

```go
func (c *UnixConn) ReadFromUnix(b []byte) (int, *UnixAddr, error)
```

ReadFromUnix 的行为类似 UnixConn.ReadFrom，但返回一个 UnixAddr。

<details><summary>英文原文</summary>

```text
ReadFromUnix acts like UnixConn.ReadFrom but returns a UnixAddr.
```

</details>

#### `UnixConn.ReadMsgUnix`

```go
func (c *UnixConn) ReadMsgUnix(b, oob []byte) (n, oobn, flags int, addr *UnixAddr, err error)
```

ReadMsgUnix 从 c 读取一条消息，把有效载荷复制进 b，把关联的带外数据复制进 oob。它返回复制进 b 的字节数、复制进 oob 的字节数、在该消息上设置的标志以及该消息的源地址。

请注意，若 len(b) == 0 且 len(oob) > 0，此函数仍会从连接中读取（并丢弃）1 个字节。

<details><summary>英文原文</summary>

```text
ReadMsgUnix reads a message from c, copying the payload into b and the associated out-of-band data into oob. It returns the number of bytes copied into b, the number of bytes copied into oob, the flags that were set on the message and the source address of the message.

Note that if len(b) == 0 and len(oob) > 0, this function will still read (and discard) 1 byte from the connection.
```

</details>

#### `UnixConn.RemoteAddr`

```go
func (c *UnixConn) RemoteAddr() Addr
```

RemoteAddr 返回远程网络地址。返回的 Addr 由 RemoteAddr 的所有调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
RemoteAddr returns the remote network address. The Addr returned is shared by all invocations of RemoteAddr, so do not modify it.
```

</details>

#### `UnixConn.SetDeadline`

```go
func (c *UnixConn) SetDeadline(t time.Time) error
```

SetDeadline 实现 Conn 的 SetDeadline 方法。

<details><summary>英文原文</summary>

```text
SetDeadline implements the Conn SetDeadline method.
```

</details>

#### `UnixConn.SetReadBuffer`

```go
func (c *UnixConn) SetReadBuffer(bytes int) error
```

SetReadBuffer 设置与该连接关联的操作系统接收缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetReadBuffer sets the size of the operating system's receive buffer associated with the connection.
```

</details>

#### `UnixConn.SetReadDeadline`

```go
func (c *UnixConn) SetReadDeadline(t time.Time) error
```

SetReadDeadline 实现 Conn 的 SetReadDeadline 方法。

<details><summary>英文原文</summary>

```text
SetReadDeadline implements the Conn SetReadDeadline method.
```

</details>

#### `UnixConn.SetWriteBuffer`

```go
func (c *UnixConn) SetWriteBuffer(bytes int) error
```

SetWriteBuffer 设置与该连接关联的操作系统发送缓冲区的大小。

<details><summary>英文原文</summary>

```text
SetWriteBuffer sets the size of the operating system's transmit buffer associated with the connection.
```

</details>

#### `UnixConn.SetWriteDeadline`

```go
func (c *UnixConn) SetWriteDeadline(t time.Time) error
```

SetWriteDeadline 实现 Conn 的 SetWriteDeadline 方法。

<details><summary>英文原文</summary>

```text
SetWriteDeadline implements the Conn SetWriteDeadline method.
```

</details>

#### `UnixConn.SyscallConn`

```go
func (c *UnixConn) SyscallConn() (syscall.RawConn, error)
```

SyscallConn 返回一个原始网络连接。这实现了 syscall.Conn 接口。

<details><summary>英文原文</summary>

```text
SyscallConn returns a raw network connection. This implements the syscall.Conn interface.
```

</details>

#### `UnixConn.Write`

```go
func (c *UnixConn) Write(b []byte) (int, error)
```

Write 实现 Conn 的 Write 方法。

<details><summary>英文原文</summary>

```text
Write implements the Conn Write method.
```

</details>

#### `UnixConn.WriteMsgUnix`

```go
func (c *UnixConn) WriteMsgUnix(b, oob []byte, addr *UnixAddr) (n, oobn int, err error)
```

WriteMsgUnix 通过 c 向 addr 写入一条消息，从 b 复制有效载荷，从 oob 复制关联的带外数据。它返回写入的有效载荷字节数和带外字节数。

请注意，若 len(b) == 0 且 len(oob) > 0，此函数仍会向连接写入 1 个字节。

<details><summary>英文原文</summary>

```text
WriteMsgUnix writes a message to addr via c, copying the payload from b and the associated out-of-band data from oob. It returns the number of payload and out-of-band bytes written.

Note that if len(b) == 0 and len(oob) > 0, this function will still write 1 byte to the connection.
```

</details>

#### `UnixConn.WriteTo`

```go
func (c *UnixConn) WriteTo(b []byte, addr Addr) (int, error)
```

WriteTo 实现 PacketConn.WriteTo 方法。

<details><summary>英文原文</summary>

```text
WriteTo implements the PacketConn.WriteTo method.
```

</details>

#### `UnixConn.WriteToUnix`

```go
func (c *UnixConn) WriteToUnix(b []byte, addr *UnixAddr) (int, error)
```

WriteToUnix 的行为类似 UnixConn.WriteTo，但接收一个 UnixAddr。

<details><summary>英文原文</summary>

```text
WriteToUnix acts like UnixConn.WriteTo but takes a UnixAddr.
```

</details>

### `type UnixListener`

```go
type UnixListener struct {
	// Has unexported fields.
}
```

UnixListener 是 Unix 域套接字监听器。客户端通常应使用 Listener 类型的变量，而不要假定为 Unix 域套接字。

<details><summary>英文原文</summary>

```text
UnixListener is a Unix domain socket listener. Clients should typically use variables of type Listener instead of assuming Unix domain sockets.
```

</details>

#### `UnixListener.Accept`

```go
func (l *UnixListener) Accept() (Conn, error)
```

Accept 实现 Listener 接口中的 Accept 方法。返回的连接类型为 *UnixConn。

<details><summary>英文原文</summary>

```text
Accept implements the Accept method in the Listener interface. Returned connections will be of type *UnixConn.
```

</details>

#### `UnixListener.AcceptUnix`

```go
func (l *UnixListener) AcceptUnix() (*UnixConn, error)
```

AcceptUnix 接受下一个传入的调用并返回新的连接。

<details><summary>英文原文</summary>

```text
AcceptUnix accepts the next incoming call and returns the new connection.
```

</details>

#### `UnixListener.Addr`

```go
func (l *UnixListener) Addr() Addr
```

Addr 返回监听器的网络地址。返回的 Addr 由所有 Addr 的调用共享，因此不要修改它。

<details><summary>英文原文</summary>

```text
Addr returns the listener's network address. The Addr returned is shared by all invocations of Addr, so do not modify it.
```

</details>

#### `UnixListener.Close`

```go
func (l *UnixListener) Close() error
```

Close 停止在 Unix 地址上监听。已接受的连接不会被关闭。

<details><summary>英文原文</summary>

```text
Close stops listening on the Unix address. Already accepted connections are not closed.
```

</details>

#### `UnixListener.File`

```go
func (l *UnixListener) File() (f *os.File, err error)
```

File 返回底层 os.File 的副本。调用者负责在用完后关闭 f。关闭 l 不影响 f，关闭 f 也不影响 l。

返回的 os.File 的文件描述符与连接的不同。使用这个副本尝试更改原件的属性未必能达到预期效果。

在 Windows 上，返回的 os.File 的文件描述符无法在其他进程中使用。

<details><summary>英文原文</summary>

```text
File returns a copy of the underlying os.File. It is the caller's responsibility to close f when finished. Closing l does not affect f, and closing f does not affect l.

The returned os.File's file descriptor is different from the connection's. Attempting to change properties of the original using this duplicate may or may not have the desired effect.

On Windows, the returned os.File's file descriptor is not usable on other processes.
```

</details>

#### `UnixListener.SetDeadline`

```go
func (l *UnixListener) SetDeadline(t time.Time) error
```

SetDeadline 设置与监听器关联的截止时间。零值时间会禁用截止时间。

<details><summary>英文原文</summary>

```text
SetDeadline sets the deadline associated with the listener. A zero time value disables the deadline.
```

</details>

#### `UnixListener.SetUnlinkOnClose`

```go
func (l *UnixListener) SetUnlinkOnClose(unlink bool)
```

SetUnlinkOnClose 设置当监听器关闭时，是否应从文件系统中移除底层套接字文件。

默认行为是仅当套接字文件由 net 包创建时才解除链接。也就是说，当监听器和底层套接字文件都是由 Listen 或 ListenUnix 的调用创建时，默认情况下关闭监听器会移除该套接字文件；但如果监听器是通过调用 FileListener 以使用已存在的套接字文件而创建的，则默认情况下关闭监听器不会移除该套接字文件。

<details><summary>英文原文</summary>

```text
SetUnlinkOnClose sets whether the underlying socket file should be removed from the file system when the listener is closed.

The default behavior is to unlink the socket file only when package net created it. That is, when the listener and the underlying socket file were created by a call to Listen or ListenUnix, then by default closing the listener will remove the socket file. but if the listener was created by a call to FileListener to use an already existing socket file, then by default closing the listener will not remove the socket file.
```

</details>

#### `UnixListener.SyscallConn`

```go
func (l *UnixListener) SyscallConn() (syscall.RawConn, error)
```

SyscallConn 返回原始网络连接。它实现 syscall.Conn 接口。

返回的 syscall.RawConn 仅支持调用 Control。Read 和 Write 会返回错误。

<details><summary>英文原文</summary>

```text
SyscallConn returns a raw network connection. This implements the syscall.Conn interface.

The returned syscall.RawConn only supports calling Control. Read and Write return an error.
```

</details>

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

在 JS 上，FileConn、FileListener、FilePacketConn 三个函数未实现。

在 JS 上，与 Interface 相关的方法和函数未实现。

在 AIX、DragonFly BSD、NetBSD、OpenBSD、Plan 9 与 Solaris 上，Interface 的 MulticastAddrs 方法未实现。

在所有 POSIX 平台上，用 ReadFrom 或 ReadFromIP 方法从 “ip4” 网络读取时，即使缓冲区还有空间，也可能不会返回一个完整的 IPv4 报文（含其报文头）。而同样的情形下，Read 或 ReadMsgIP 却可能返回完整报文。因此，如果你需要收到完整报文，建议不要使用这些方法。

Go 1 兼容性准则使我们无法改变这些方法的行为；请改用 Read 或 ReadMsgIP。

在 JS 与 Plan 9 上，与 IPConn 相关的方法和函数未实现。

在 DragonFly BSD 与 OpenBSD 上，监听 “tcp” 与 “udp” 网络并不会同时监听 IPv4 与 IPv6 连接。原因是 IPv4 流量不会被路由到 IPv6 套接字 —— 若要同时支持两种地址族，必须使用两个独立的套接字。详见 inet6(4)。

在 Windows 上，syscall.RawConn 的 Write 方法没有与运行时的网络轮询器集成：它无法等待连接变为可写，也不遵守截止时间。如果用户提供的回调返回 false，Write 方法会立即失败。

在 JS 与 Plan 9 上，syscall.RawConn 的 Control、Read、Write 方法未实现。

在 JS 上，TCPConn 与 TCPListener 的 File 方法未实现。

在 Plan 9 上，UDPConn 的 ReadMsgUDP 与 WriteMsgUDP 方法未实现。

在 JS 上，与 UDPConn 相关的方法和函数未实现。

在 JS、WASIP1 与 Plan 9 上，与 UnixConn、UnixListener 相关的方法和函数未实现。

在 Windows 上，与 UnixConn、UnixListener 相关的方法和函数对 “unixgram” 与 “unixpacket” 不起作用。

<details><summary>英文原文</summary>

```text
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
```

</details>

---

## 附：源文件与子目录

- **包定位**：`package net`（源码目录 `$(go env GOROOT)/src/net`）
- **示例源文件**：`example_test.go`（23 个示例）
- **本机 Go 版本**：go1.27.1 windows/amd64
