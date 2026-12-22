using System.Diagnostics;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace ClipVault.Native.Host;

/// <summary>
/// Native C# in-app release downloader matching app/src/electron/main.cjs:
/// strict release host allowlist, concurrent route speed probe, Range resume,
/// PE MZ + optional SHA-256 verification, and safe detached installer launch.
/// </summary>
public sealed class UpdateDownloader
{
    private const int ProbeBytes = 256 * 1024;
    private const long SlowSpeedThresholdBps = 150 * 1024;
    private const long SlowSpeedMinElapsedMs = 7000;
    private const long SlowSpeedSustainMs = 4000;

    private static readonly HashSet<string> AllowedMirrorHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        "gh-proxy.org",
        "hk.gh-proxy.org",
        "cdn.gh-proxy.org",
        "edgeone.gh-proxy.org",
        "gh-proxy.com",
        "hk.gh-proxy.com",
        "cdn.gh-proxy.com",
        "edgeone.gh-proxy.com",
        "wget.la",
        "ghproxy.vip",
    };

    private static readonly (string Id, string Label, string Prefix)[] ReleaseMirrors =
    [
        ("ghproxy_org", "国内加速 1 · gh-proxy.org", "https://gh-proxy.org/"),
        ("ghproxy_edgeone", "国内加速 2 · EdgeOne", "https://edgeone.gh-proxy.org/"),
        ("ghproxy_cdn", "国内加速 3 · CDN", "https://cdn.gh-proxy.org/"),
        ("ghproxy_hk", "港澳加速 · hk.gh-proxy.org", "https://hk.gh-proxy.org/"),
        ("wget_la", "国内加速 4 · wget.la", "https://wget.la/"),
        ("ghproxy_com", "国内加速 5 · gh-proxy.com", "https://gh-proxy.com/"),
    ];

    private readonly string _updatesDir;
    private readonly Action<object> _emitProgress;
    private readonly HttpClient _http;
    private CancellationTokenSource? _activeCts;
    private CancellationTokenSource? _routeSwitchCts;
    private volatile bool _manualSwitch;

    public UpdateDownloader(string updatesDir, Action<object> emitProgress)
    {
        _updatesDir = updatesDir;
        _emitProgress = emitProgress;
        Directory.CreateDirectory(_updatesDir);

        var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            AutomaticDecompression = System.Net.DecompressionMethods.None,
            ConnectTimeout = TimeSpan.FromSeconds(10),
        };
        _http = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("ClipVault/3.6.2 (Windows; NativeUpdater)");
    }

    public static bool IsAllowedReleaseUrl(string? urlStr)
    {
        if (!Uri.TryCreate(urlStr, UriKind.Absolute, out var u)) return false;
        if (!string.Equals(u.Scheme, "https", StringComparison.OrdinalIgnoreCase)) return false;
        var host = u.Host.ToLowerInvariant();
        if (host == "github.com" && u.AbsolutePath.StartsWith("/wanqianly/clipvault/releases/", StringComparison.OrdinalIgnoreCase))
            return true;
        if (host is "objects.githubusercontent.com" or "release-assets.githubusercontent.com")
            return true;
        if (AllowedMirrorHosts.Contains(host) &&
            u.AbsolutePath.Contains("/https://github.com/wanqianly/clipvault/releases/", StringComparison.OrdinalIgnoreCase))
            return true;
        return false;
    }

    public void Cancel()
    {
        try { _activeCts?.Cancel(); } catch { }
        try { _routeSwitchCts?.Cancel(); } catch { }
    }

    public void SwitchRoute()
    {
        _manualSwitch = true;
        try { _routeSwitchCts?.Cancel(); } catch { }
    }

    public async Task<object> DownloadAsync(string url, string filename, string version, string routeMode, string expectedSha256)
    {
        Cancel();
        var safeFilename = Regex.Replace(Path.GetFileName(filename ?? string.Empty), @"[^a-zA-Z0-9._-]", "_");
        if (string.IsNullOrWhiteSpace(safeFilename) || !safeFilename.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            return new { ok = false, error = "非法安装包文件名" };
        if (!IsAllowedReleaseUrl(url))
            return new { ok = false, error = "下载地址不在官方发布域名白名单内" };

        Directory.CreateDirectory(_updatesDir);
        var partPath = Path.Combine(_updatesDir, $"{safeFilename}.part");
        var finalPath = Path.Combine(_updatesDir, safeFilename);

        _activeCts = new CancellationTokenSource();
        var ct = _activeCts.Token;

        var rawCandidates = BuildCandidates(url, routeMode);
        List<RouteCandidate> candidates = rawCandidates;

        try
        {
            if (string.Equals(routeMode, "auto", StringComparison.OrdinalIgnoreCase) && rawCandidates.Count > 1)
            {
                _emitProgress(new
                {
                    status = "probing",
                    filename = safeFilename,
                    version,
                    percent = 0,
                    receivedBytes = 0L,
                    totalBytes = 0L,
                    routeLabel = $"正在并发测速 {rawCandidates.Count} 条线路，自动分配最快节点...",
                });
                candidates = await RaceRoutesAsync(rawCandidates, ct);
            }

            long knownTotal = 0;
            var failures = new List<string>();
            (bool Ok, string Reason, long Size, string Sha256, bool ShaVerified)? verified = null;

            for (int i = 0; i < candidates.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                var route = candidates[i];
                var existing = File.Exists(partPath) ? new FileInfo(partPath).Length : 0;
                var resumeOffset = existing >= 64 * 1024 ? existing : 0;
                var hasAlt = i < candidates.Count - 1;
                _manualSwitch = false;

                _emitProgress(new
                {
                    status = "downloading",
                    filename = safeFilename,
                    version,
                    receivedBytes = resumeOffset,
                    totalBytes = knownTotal,
                    percent = knownTotal > 0 ? Math.Min(99.0, Math.Round(resumeOffset * 1000.0 / knownTotal) / 10.0) : 0.0,
                    speedBps = route.SpeedBps,
                    probedSpeedBps = route.SpeedBps,
                    etaSec = 0,
                    routeLabel = i > 0 ? $"自动切换至 {route.Label}{(resumeOffset > 0 ? "（续传）" : "")}" : route.Label,
                });

                using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
                _routeSwitchCts = linked;
                try
                {
                    knownTotal = await DownloadWithRedirectsAsync(route, partPath, safeFilename, version, resumeOffset, knownTotal, hasAlt, linked.Token);
                    _emitProgress(new
                    {
                        status = "verifying",
                        filename = safeFilename,
                        version,
                        receivedBytes = knownTotal,
                        totalBytes = knownTotal,
                        percent = 99.5,
                        speedBps = 0L,
                        etaSec = 0,
                        routeLabel = route.Label,
                    });
                    var check = VerifyPeExecutable(partPath, expectedSha256);
                    if (!check.Ok)
                    {
                        try { if (File.Exists(partPath)) File.Delete(partPath); } catch { }
                        throw new InvalidOperationException(check.Reason);
                    }
                    verified = check;
                    if (File.Exists(finalPath)) File.Delete(finalPath);
                    File.Move(partPath, finalPath);
                    var ready = new
                    {
                        status = "ready",
                        filename = safeFilename,
                        version,
                        filePath = finalPath,
                        receivedBytes = check.Size,
                        totalBytes = check.Size,
                        percent = 100.0,
                        speedBps = 0L,
                        etaSec = 0,
                        sha256 = check.Sha256,
                        sha256Verified = check.ShaVerified,
                        routeLabel = route.Label,
                    };
                    _emitProgress(ready);
                    return new
                    {
                        ok = true,
                        ready.status,
                        ready.filename,
                        ready.version,
                        ready.filePath,
                        ready.receivedBytes,
                        ready.totalBytes,
                        ready.percent,
                        ready.speedBps,
                        ready.etaSec,
                        ready.sha256,
                        ready.sha256Verified,
                        ready.routeLabel,
                    };
                }
                catch (SlowRouteException ex)
                {
                    failures.Add($"{route.Label}：{ex.Message}");
                }
                catch (OperationCanceledException) when (_manualSwitch && !ct.IsCancellationRequested)
                {
                    failures.Add($"{route.Label}：手动切换线路");
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    failures.Add($"{route.Label}：{ex.Message}");
                }
                finally
                {
                    if (_routeSwitchCts == linked) _routeSwitchCts = null;
                }
            }

            if (verified == null)
            {
                var detail = failures.Count > 0
                    ? $"已尝试 {failures.Count} 条下载线路均失败（{string.Join("；", failures.Take(3))}）"
                    : "全部下载线路均失败";
                throw new InvalidOperationException(detail);
            }
            return new { ok = false, error = "下载未完成" };
        }
        catch (OperationCanceledException)
        {
            try { if (File.Exists(partPath)) File.Delete(partPath); } catch { }
            return new { ok = false, cancelled = true };
        }
        catch (Exception ex)
        {
            try { if (File.Exists(partPath)) File.Delete(partPath); } catch { }
            _emitProgress(new { status = "error", filename = safeFilename, version, error = ex.Message });
            return new { ok = false, error = ex.Message };
        }
    }

    public (bool Ok, string? Error) LaunchInstaller(string filePath)
    {
        try
        {
            var target = Path.GetFullPath(filePath ?? string.Empty);
            var baseDir = Path.GetFullPath(_updatesDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!target.StartsWith(baseDir, StringComparison.OrdinalIgnoreCase))
                return (false, "非法安装包路径");
            var check = VerifyPeExecutable(target, string.Empty);
            if (!check.Ok) return (false, check.Reason);
            Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
            return (true, null);
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    private static List<RouteCandidate> BuildCandidates(string url, string routeMode)
    {
        var list = new List<RouteCandidate>();
        if (string.Equals(routeMode, "direct", StringComparison.OrdinalIgnoreCase))
        {
            list.Add(new RouteCandidate("direct", "GitHub 官方直连", url));
            foreach (var m in ReleaseMirrors)
                list.Add(new RouteCandidate(m.Id, m.Label, m.Prefix + url));
        }
        else if (string.Equals(routeMode, "mirror", StringComparison.OrdinalIgnoreCase))
        {
            foreach (var m in ReleaseMirrors)
                list.Add(new RouteCandidate(m.Id, m.Label, m.Prefix + url));
            list.Add(new RouteCandidate("direct", "GitHub 官方直连", url));
        }
        else
        {
            list.Add(new RouteCandidate("direct", "GitHub 官方直连", url));
            foreach (var m in ReleaseMirrors)
                list.Add(new RouteCandidate(m.Id, m.Label, m.Prefix + url));
        }
        return list;
    }

    private async Task<List<RouteCandidate>> RaceRoutesAsync(List<RouteCandidate> candidates, CancellationToken ct)
    {
        var tasks = candidates.Select(c => ProbeSingleRouteAsync(c, ct)).ToList();
        var results = await Task.WhenAll(tasks);
        var healthy = results.Where(r => r.Ok && r.SpeedBps > 0).OrderByDescending(r => r.SpeedBps).ToList();
        var failed = results.Where(r => !r.Ok || r.SpeedBps <= 0).ToList();
        return healthy.Concat(failed).ToList();
    }

    private async Task<RouteCandidate> ProbeSingleRouteAsync(RouteCandidate route, CancellationToken ct)
    {
        if (!IsAllowedReleaseUrl(route.Url)) return route;
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromMilliseconds(3500));
        var sw = Stopwatch.StartNew();
        try
        {
            using var resp = await SendWithRedirectsAsync(route.Url, 0, ProbeBytes - 1, cts.Token);
            if ((int)resp.StatusCode is not (200 or 206)) return route;
            await using var stream = await resp.Content.ReadAsStreamAsync(cts.Token);
            var buf = new byte[Math.Min(64 * 1024, ProbeBytes)];
            int total = 0;
            bool checkedMz = false;
            while (total < ProbeBytes)
            {
                var n = await stream.ReadAsync(buf, cts.Token);
                if (n <= 0) break;
                if (!checkedMz && n >= 2)
                {
                    if (buf[0] != 0x4D || buf[1] != 0x5A) return route;
                    checkedMz = true;
                }
                total += n;
            }
            if (checkedMz && total > 0)
            {
                var sec = Math.Max(0.05, sw.Elapsed.TotalSeconds);
                return route with { Ok = true, SpeedBps = (long)(total / sec) };
            }
        }
        catch { }
        return route;
    }

    private async Task<long> DownloadWithRedirectsAsync(
        RouteCandidate route, string partPath, string safeFilename, string version,
        long resumeOffset, long knownTotal, bool hasAlternative, CancellationToken ct)
    {
        using var resp = await SendWithRedirectsAsync(route.Url, resumeOffset, null, ct);
        var status = (int)resp.StatusCode;
        var isPartial = status == 206 && resumeOffset > 0;
        if (status != 200 && !isPartial)
            throw new InvalidOperationException($"服务器返回 HTTP {status}");

        long effectiveOffset = 0;
        long expectedTotal = knownTotal;
        if (isPartial && resp.Content.Headers.ContentRange is { From: var fromVal, Length: var lenVal } && fromVal == resumeOffset)
        {
            effectiveOffset = resumeOffset;
            if (lenVal.HasValue) expectedTotal = lenVal.Value;
        }
        if (expectedTotal <= 0 && resp.Content.Headers.ContentLength is { } cl && cl > 0)
            expectedTotal = effectiveOffset > 0 ? effectiveOffset + cl : cl;

        await using var netStream = await resp.Content.ReadAsStreamAsync(ct);
        await using var fs = new FileStream(partPath, effectiveOffset > 0 ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None, 256 * 1024, true);

        var buffer = new byte[256 * 1024];
        long received = effectiveOffset;
        var sw = Stopwatch.StartNew();
        long lastEmitMs = 0;
        long? lowSpeedSinceMs = null;
        var samples = new Queue<(long Ms, long Bytes)>();
        samples.Enqueue((0, received));

        while (true)
        {
            var n = await netStream.ReadAsync(buffer, ct);
            if (n <= 0) break;
            await fs.WriteAsync(buffer.AsMemory(0, n), ct);
            received += n;

            var nowMs = sw.ElapsedMilliseconds;
            samples.Enqueue((nowMs, received));
            while (samples.Count > 2 && nowMs - samples.Peek().Ms > 5000) samples.Dequeue();
            var oldest = samples.Peek();
            var winSec = Math.Max(0.25, (nowMs - oldest.Ms) / 1000.0);
            var speedBps = Math.Max(0L, (long)((received - oldest.Bytes) / winSec));

            if (speedBps < SlowSpeedThresholdBps && nowMs >= SlowSpeedMinElapsedMs)
                lowSpeedSinceMs ??= nowMs;
            else
                lowSpeedSinceMs = null;

            if (hasAlternative && lowSpeedSinceMs.HasValue && nowMs - lowSpeedSinceMs.Value >= SlowSpeedSustainMs)
                throw new SlowRouteException($"当前线路过慢（{speedBps / 1024} KB/s），正在切换更快节点");

            if (nowMs - lastEmitMs >= 180)
            {
                lastEmitMs = nowMs;
                var percent = expectedTotal > 0 ? Math.Min(99.0, Math.Round(received * 1000.0 / expectedTotal) / 10.0) : 0.0;
                var etaSec = expectedTotal > 0 && speedBps > 0 ? (int)Math.Max(1, Math.Round((expectedTotal - received) / (double)speedBps)) : 0;
                _emitProgress(new
                {
                    status = "downloading",
                    filename = safeFilename,
                    version,
                    receivedBytes = received,
                    totalBytes = expectedTotal,
                    percent,
                    speedBps,
                    probedSpeedBps = route.SpeedBps,
                    etaSec,
                    routeLabel = route.Label,
                });
            }
        }

        if (expectedTotal > 0 && received < expectedTotal)
            throw new InvalidOperationException($"下载不完整（{received}/{expectedTotal} 字节）");
        return expectedTotal > 0 ? expectedTotal : received;
    }

    private async Task<HttpResponseMessage> SendWithRedirectsAsync(string url, long rangeFrom, long? rangeTo, CancellationToken ct)
    {
        var current = url;
        for (int i = 0; i <= 6; i++)
        {
            if (!IsAllowedReleaseUrl(current))
                throw new InvalidOperationException("重定向目标不在官方发布域名白名单内");
            using var req = new HttpRequestMessage(HttpMethod.Get, current);
            if (rangeFrom > 0 || rangeTo.HasValue)
                req.Headers.Range = new RangeHeaderValue(rangeFrom, rangeTo);
            var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            if ((int)resp.StatusCode is >= 300 and < 400 && resp.Headers.Location != null)
            {
                var next = resp.Headers.Location.IsAbsoluteUri
                    ? resp.Headers.Location.ToString()
                    : new Uri(new Uri(current), resp.Headers.Location).ToString();
                resp.Dispose();
                current = next;
                continue;
            }
            return resp;
        }
        throw new InvalidOperationException("下载重定向次数过多");
    }

    private static (bool Ok, string Reason, long Size, string Sha256, bool ShaVerified) VerifyPeExecutable(string filePath, string expectedSha256)
    {
        if (!File.Exists(filePath)) return (false, "安装包文件不存在", 0, string.Empty, false);
        var info = new FileInfo(filePath);
        if (info.Length < 1024 * 1024) return (false, "安装包体积异常，可能下载不完整", info.Length, string.Empty, false);
        using (var fs = File.OpenRead(filePath))
        {
            var hdr = new byte[2];
            if (fs.Read(hdr, 0, 2) < 2 || hdr[0] != 0x4D || hdr[1] != 0x5A)
                return (false, "文件不是有效的 Windows 可执行安装包", info.Length, string.Empty, false);
            fs.Position = 0;
            var hash = Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();
            if (!string.IsNullOrWhiteSpace(expectedSha256))
            {
                var norm = expectedSha256.Trim().Replace("sha256:", string.Empty, StringComparison.OrdinalIgnoreCase).ToLowerInvariant();
                if (!string.Equals(hash, norm, StringComparison.OrdinalIgnoreCase))
                    return (false, "SHA-256 校验不匹配，已丢弃文件", info.Length, hash, false);
                return (true, string.Empty, info.Length, hash, true);
            }
            return (true, string.Empty, info.Length, hash, false);
        }
    }

    private sealed record RouteCandidate(string Id, string Label, string Url, bool Ok = false, long SpeedBps = 0);
    private sealed class SlowRouteException(string message) : Exception(message);
}
