package cc.lik.footprint;

import lombok.RequiredArgsConstructor;
import org.pf4j.PluginWrapper;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;

/**
 * 前台静态资源版本。
 *
 * <p>插件版本号在开发阶段经常保持不变，而静态资源又按一年缓存；只写
 * {@code ?version=2.0.5} 会让浏览器继续执行旧脚本。这里把关键前端入口文件的
 * 内容摘要附加到版本号后，文件一变 URL 就变，不需要等正式发版。</p>
 */
@Component
@RequiredArgsConstructor
public class FootprintAssetRevision {

    private static final List<String> ENTRY_RESOURCES = List.of(
        "static/js/footprint.js",
        "static/js/travel-memory.js",
        "static/js/travel-wall.js",
        "static/js/memory-shelf.js",
        "static/js/groups-direct.js",
        "static/css/travel-memory.css",
        "static/css/travel-wall.css",
        "static/css/memory-shelf.css"
    );

    private final PluginWrapper pluginWrapper;
    private volatile String cachedVersion;

    public String current() {
        String cached = cachedVersion;
        if (cached != null) {
            return cached;
        }
        synchronized (this) {
            if (cachedVersion == null) {
                cachedVersion = buildVersion();
            }
            return cachedVersion;
        }
    }

    private String buildVersion() {
        String pluginVersion = pluginWrapper.getDescriptor().getVersion();
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            ClassLoader loader = pluginWrapper.getPluginClassLoader();
            boolean hashed = false;
            for (String resource : ENTRY_RESOURCES) {
                try (InputStream input = loader.getResourceAsStream(resource)) {
                    if (input == null) {
                        continue;
                    }
                    hashed = true;
                    digest.update(resource.getBytes(StandardCharsets.UTF_8));
                    digest.update(input.readAllBytes());
                }
            }
            if (!hashed) {
                return pluginVersion;
            }
            String hash = HexFormat.of().formatHex(digest.digest(), 0, 6);
            return pluginVersion + "-" + hash;
        } catch (Exception e) {
            return pluginVersion;
        }
    }
}
