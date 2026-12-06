package cc.lik.footprint.migration;

import cc.lik.footprint.dto.AccentColor;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.Setting;
import run.halo.app.extension.ConfigMap;
import run.halo.app.extension.GroupVersionKind;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.Secret;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * <p>把 2.9.18 及更早版本堆在 {@code globe3d} 一个分组里的配置，拆分到
 * {@code tianditu} / {@code ticket} / {@code cityWall} 三个新分组，并把明文存放的
 * 天地图 Key 迁移到 Halo Secret。</p>
 *
 * <p>整个过程是幂等的：迁移完成后 {@code globe3d} 中不再留有可迁移字段，重复执行
 * 直接短路返回。迁移失败不会影响插件启动，也不会影响前台——
 * {@code FootprintServiceImpl} 读配置时对这些字段保留了 globe3d 兜底。</p>
 *
 * <p>另一项：{@code base} 分组的主题色。2.0.0 之前是文本框 {@code hsla}（{@code h,s%,l%}），
 * 现在是取色组件 {@code accentColor}（{@code #rrggbb}）。Halo 会把取色组件的默认值写进
 * {@code accentColor}，所以不能靠「新字段为空才读旧字段」——旧的 {@code hsla} 还在，就说明
 * 站长还没在新组件里改过颜色：换算后写进 {@code accentColor}，再删掉 {@code hsla}。</p>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class SettingsMigration {

    /** 与 plugin.yaml 的 spec.configMapName 保持一致 */
    private static final String CONFIG_MAP_NAME = "plugin-footprint-configmap";
    private static final String SETTING_NAME = "plugin-footprint-settings";
    private static final String FEATURE_GROUP = "features";
    private static final String CITY_WALL_GROUP = "cityWall";

    /** 拆分前所有 3D 相关配置的存放分组 */
    private static final String LEGACY_GROUP = "globe3d";

    private static final String BASE_GROUP = "base";
    private static final String LEGACY_ACCENT = "hsla";
    private static final String ACCENT = "accentColor";

    /** 迁移明文天地图 Key 时创建的 Secret 名称 */
    private static final String TIANDITU_SECRET_NAME = "footprint-tianditu-key";

    private static final String LEGACY_TIANDITU_KEY = "tiandituKey";
    private static final String TIANDITU_SECRET_FIELD = "tiandituKeySecretName";

    /**
     * 拆分后新分组仍保留在 globe3d 的字段：globeTitle / globeDesc / globeLabels
     * 不在此列，它们留在原地，不需要搬迁。
     */
    private static final Map<String, List<String>> FIELD_MOVES = Map.of(
        "tianditu", List.of("enableTerrainDefault"),
        "ticket", List.of(
            "ticketGalleryStyle",
            "enableTicketJourneyReplay",
            "enableTicketSeasonLight",
            "enableTicketOracle",
            "enableTicketLetter",
            "enableTicketPassport"
        ),
        "cityWall", List.of(
            "mobileCityWallColumns",
            "enableTimeCapsule",
            "enableInsight",
            "cityCardHoverCarousel",
            "enablePostcard"
        )
    );

    /**
     * 后端曾读取但 settings.yaml 中从未定义、前端也从未使用的遗留字段，顺带清掉。
     */
    private static final List<String> OBSOLETE_FIELDS = List.of("ticketGalleryInfoStyle");

    private final ReactiveExtensionClient client;
    private final ObjectMapper objectMapper = new ObjectMapper();

    /**
     * 执行迁移。任何异常都被吞掉并记日志——调用方位于插件启动路径上，
     * 迁移失败必须是「不影响使用」而不是「插件起不来」。
     */
    public Mono<Void> migrate() {
        Mono<Void> configMigration = client.fetch(ConfigMap.class, CONFIG_MAP_NAME)
            .flatMap(this::migrateConfigMap)
            .onErrorResume(e -> {
                log.error("足迹插件配置迁移失败，将继续使用 globe3d 中的原配置", e);
                return Mono.empty();
            })
            .then();
        return configMigration
            .then(ensureTravelWallSettingFields())
            .then(ensureFeatureSettingFields());
    }

    /**
     * DevTools 热重载会刷新插件资源，但已经保存的 Setting 表单不会自动补上新增字段。
     * 这里按字段名幂等补齐，避免用户必须卸载重装插件或重启 Halo。
     */
    private Mono<Void> ensureTravelWallSettingFields() {
        return client.fetch(Setting.class, SETTING_NAME)
            .flatMap(setting -> {
                if (setting.getSpec() == null || setting.getSpec().getForms() == null) {
                    return Mono.empty();
                }
                var cityWall = setting.getSpec().getForms().stream()
                    .filter(form -> CITY_WALL_GROUP.equals(form.getGroup()))
                    .findFirst()
                    .orElse(null);
                if (cityWall == null) {
                    return Mono.empty();
                }
                List<Object> schema = cityWall.getFormSchema() == null
                    ? new ArrayList<>()
                    : new ArrayList<>(cityWall.getFormSchema());
                boolean changed = appendField(schema, Map.of(
                    "$formkit", "checkbox",
                    "label", "启用旅行记忆墙",
                    "name", "enableTravelWall",
                    "value", false,
                    "help", "警告：开启后会加载全部足迹照片，照片较多时可能增加流量、"
                        + "占用内存并延长加载时间，请根据站点数据量谨慎启用。"
                ));
                changed |= appendField(schema, Map.of(
                    "$formkit", "text",
                    "label", "记忆墙标题",
                    "name", "travelWallTitle",
                    "value", "城市记忆墙",
                    "help", "显示在记忆墙场景框左上角；留空则不显示标题。"
                ));
                changed |= appendField(schema, Map.of(
                    "$formkit", "text",
                    "label", "竖排题字",
                    "name", "travelWallMotto",
                    "value", "人生得意须尽欢",
                    "help", "显示在记忆墙右侧；留空则隐藏，文字较长时会自动缩小字号。"
                ));
                changed |= upsertField(schema, Map.of(
                    "$formkit", "select",
                    "label", "记忆墙场景样式",
                    "name", "travelWallStyle",
                    "value", "classic",
                    "options", List.of(
                        Map.of("label", "经典软木板", "value", "classic"),
                        Map.of("label", "旅行手账", "value", "scrapbook")
                    ),
                    "help", "选择旅行记忆墙的场景语言。默认使用经典软木板，"
                        + "也可以切换为旅行手账。"
                ));
                if (!changed) {
                    return Mono.empty();
                }
                cityWall.setFormSchema(schema);
                return client.update(setting)
                    .doOnNext(updated -> log.info(
                        "足迹插件设置表单已补齐旅行记忆墙配置"))
                    .then();
            })
            .onErrorResume(e -> {
                log.error("补齐旅行记忆墙设置表单失败，可在下次插件重载后重试", e);
                return Mono.empty();
            });
    }

    /**
     * 补齐前台顶层功能入口开关。Halo DevTools 热重载不会自动把新增 Setting 分组
     * 写进已经保存的 Setting 资源，因此这里创建缺失的 features 分组，并逐项补齐字段。
     */
    private Mono<Void> ensureFeatureSettingFields() {
        return client.fetch(Setting.class, SETTING_NAME)
            .flatMap(setting -> {
                if (setting.getSpec() == null || setting.getSpec().getForms() == null) {
                    return Mono.empty();
                }
                List<Setting.SettingForm> forms =
                    new ArrayList<>(setting.getSpec().getForms());
                Setting.SettingForm features = forms.stream()
                    .filter(form -> FEATURE_GROUP.equals(form.getGroup()))
                    .findFirst()
                    .orElse(null);
                boolean changed = false;
                if (features == null) {
                    features = new Setting.SettingForm();
                    features.setGroup(FEATURE_GROUP);
                    features.setLabel("前台功能入口");
                    features.setFormSchema(new ArrayList<>());
                    int insertAt = forms.size();
                    for (int index = 0; index < forms.size(); index++) {
                        if (BASE_GROUP.equals(forms.get(index).getGroup())) {
                            insertAt = index + 1;
                            break;
                        }
                    }
                    forms.add(insertAt, features);
                    changed = true;
                }
                List<Object> schema = features.getFormSchema() == null
                    ? new ArrayList<>()
                    : new ArrayList<>(features.getFormSchema());
                for (Map<String, Object> field : featureSettingFields()) {
                    changed |= upsertField(schema, field);
                }
                if (!changed) {
                    return Mono.empty();
                }
                features.setFormSchema(schema);
                setting.getSpec().setForms(forms);
                return client.update(setting)
                    .doOnNext(updated -> log.info(
                        "足迹插件设置表单已补齐前台功能入口配置"))
                    .then();
            })
            .onErrorResume(e -> {
                log.error("补齐前台功能入口设置表单失败，可在下次插件重载后重试", e);
                return Mono.empty();
            });
    }

    private List<Map<String, Object>> featureSettingFields() {
        return List.of(
            Map.of(
                "$formkit", "checkbox",
                "name", "enableCityWall",
                "label", "启用城记",
                "value", true,
                "help", "控制「城记」入口。关闭后隐藏入口并停止响应 ?view=city；"
                    + "仍可从地图标记进入单个城市相册。"
            ),
            Map.of(
                "$formkit", "checkbox",
                "name", "enableFootprintGroups",
                "label", "启用旅途",
                "value", true,
                "help", "控制「旅途」入口及其中的旅途集、未来足迹。"
                    + "关闭后隐藏 3D 与 2D 入口，并停止响应 ?view=groups。"
            ),
            Map.of(
                "$formkit", "checkbox",
                "name", "enableMemoryShelf",
                "label", "启用世界这本书",
                "value", true,
                "help", "控制「这本书」入口。关闭后隐藏入口、停止加载书架资源，"
                    + "并停止响应 ?view=books。"
            ),
            Map.of(
                "$formkit", "checkbox",
                "name", "enableTicketGallery",
                "label", "启用票根册",
                "value", true,
                "help", "控制票根册及城市页里的票根入口。关闭后隐藏相关按钮和票根计数，"
                    + "并停止响应 ?view=tickets；已保存的票根数据不会删除。"
            ),
            Map.of(
                "$formkit", "checkbox",
                "name", "enableGuestbook",
                "label", "启用留言板",
                "value", true,
                "help", "控制留言板入口和评论面板。关闭后不加载评论组件；"
                    + "只有站点已启用评论且安装评论组件时才具备开启条件。"
            )
        );
    }

    private boolean appendField(List<Object> schema, Map<String, Object> field) {
        String name = String.valueOf(field.get("name"));
        boolean exists = schema.stream()
            .filter(Map.class::isInstance)
            .map(Map.class::cast)
            .anyMatch(item -> name.equals(item.get("name")));
        if (exists) {
            return false;
        }
        schema.add(field);
        return true;
    }

    private boolean upsertField(List<Object> schema, Map<String, Object> field) {
        String name = String.valueOf(field.get("name"));
        for (int index = 0; index < schema.size(); index++) {
            Object item = schema.get(index);
            if (!(item instanceof Map<?, ?> current) ||
                !name.equals(current.get("name"))) {
                continue;
            }
            if (Objects.equals(current, field)) {
                return false;
            }
            schema.set(index, field);
            return true;
        }
        schema.add(field);
        return true;
    }

    private Mono<Void> migrateConfigMap(ConfigMap configMap) {
        Map<String, String> data = configMap.getData();
        if (data == null) {
            return Mono.empty();
        }
        boolean accentMoved = migrateAccentColor(data);
        if (!data.containsKey(LEGACY_GROUP)) {
            return accentMoved ? saveConfigMap(configMap, data) : Mono.empty();
        }

        ObjectNode legacy = readGroup(data, LEGACY_GROUP);
        if (!needsMigration(legacy)) {
            return accentMoved ? saveConfigMap(configMap, data) : Mono.empty();
        }

        Map<String, ObjectNode> groups = new LinkedHashMap<>();
        FIELD_MOVES.forEach((group, fields) -> {
            ObjectNode target = readGroup(data, group);
            for (String fieldName : fields) {
                // 用户在新分组里已经保存过的值优先，不被旧值覆盖
                if (legacy.has(fieldName) && !target.has(fieldName)) {
                    target.set(fieldName, legacy.get(fieldName));
                }
                legacy.remove(fieldName);
            }
            groups.put(group, target);
        });

        OBSOLETE_FIELDS.forEach(legacy::remove);

        String plainKey = legacy.path(LEGACY_TIANDITU_KEY).asText("");
        ObjectNode tianditu = groups.get("tianditu");
        boolean needSecret = !plainKey.isBlank()
            && tianditu.path(TIANDITU_SECRET_FIELD).asText("").isBlank();

        Mono<Void> ensureSecret = needSecret
            ? ensureTiandituSecret(plainKey)
                .doOnNext(secretName -> {
                    tianditu.put(TIANDITU_SECRET_FIELD, secretName);
                    // 仅在 Secret 确实就绪后才删除明文，否则宁可留着让兜底逻辑继续生效
                    legacy.remove(LEGACY_TIANDITU_KEY);
                })
                .onErrorResume(e -> {
                    log.error("迁移天地图 Key 到 Secret 失败，保留 globe3d 中的明文配置", e);
                    return Mono.empty();
                })
                .then()
            : Mono.empty();

        return ensureSecret.then(Mono.defer(() -> {
            groups.forEach((group, node) -> writeGroup(data, group, node));
            writeGroup(data, LEGACY_GROUP, legacy);
            configMap.setData(data);
            return client.update(configMap)
                .doOnSuccess(unused -> log.info(
                    "足迹插件配置迁移完成：globe3d 已拆分为 globe3d / tianditu / ticket / cityWall"))
                .then();
        }));
    }

    /**
     * 旧的 {@code hsla} 换算成 {@code accentColor} 并删掉。返回是否改动了 data。
     */
    private boolean migrateAccentColor(Map<String, String> data) {
        if (!data.containsKey(BASE_GROUP)) {
            return false;
        }
        ObjectNode base = readGroup(data, BASE_GROUP);
        if (!base.has(LEGACY_ACCENT)) {
            return false;
        }
        base.put(ACCENT, AccentColor.normalize(base.path(LEGACY_ACCENT).asText(null)));
        base.remove(LEGACY_ACCENT);
        writeGroup(data, BASE_GROUP, base);
        log.info("足迹插件主题色已从 hsl 文本换成取色组件的值 {}", base.path(ACCENT).asText());
        return true;
    }

    private Mono<Void> saveConfigMap(ConfigMap configMap, Map<String, String> data) {
        configMap.setData(data);
        return client.update(configMap).then();
    }

    /**
     * 判断 globe3d 里是否还残留着需要搬走的字段。迁移完成后这里返回 false，
     * 后续每次启动都直接短路。
     */
    private boolean needsMigration(ObjectNode legacy) {
        boolean hasMovable = FIELD_MOVES.values().stream()
            .flatMap(List::stream)
            .anyMatch(legacy::has);
        boolean hasObsolete = OBSOLETE_FIELDS.stream().anyMatch(legacy::has);
        boolean hasPlainKey = !legacy.path(LEGACY_TIANDITU_KEY).asText("").isBlank();
        return hasMovable || hasObsolete || hasPlainKey;
    }

    /**
     * 创建（或复用）承载天地图 Key 的 Secret，返回其名称。
     */
    private Mono<String> ensureTiandituSecret(String plainKey) {
        return client.fetch(Secret.class, TIANDITU_SECRET_NAME)
            .map(existing -> {
                log.info("Secret [{}] 已存在，直接复用", TIANDITU_SECRET_NAME);
                return existing.getMetadata().getName();
            })
            .switchIfEmpty(Mono.defer(() -> client.create(buildTiandituSecret(plainKey))
                .map(created -> {
                    log.info("已将明文天地图 Key 迁移到 Secret [{}]", TIANDITU_SECRET_NAME);
                    return created.getMetadata().getName();
                })));
    }

    private Secret buildTiandituSecret(String plainKey) {
        GroupVersionKind gvk = GroupVersionKind.fromExtension(Secret.class);
        Metadata metadata = new Metadata();
        metadata.setName(TIANDITU_SECRET_NAME);

        Secret secret = new Secret();
        secret.setApiVersion(gvk.groupVersion().toString());
        secret.setKind(gvk.kind());
        secret.setMetadata(metadata);
        secret.setType(Secret.SECRET_TYPE_OPAQUE);
        // 字段名必须是 key：settings.yaml 的 requiredKeys 与服务端读取逻辑都按此约定
        secret.setStringData(Map.of("key", plainKey));
        return secret;
    }

    private ObjectNode readGroup(Map<String, String> data, String group) {
        String raw = data.get(group);
        if (raw == null || raw.isBlank()) {
            return objectMapper.createObjectNode();
        }
        try {
            return objectMapper.readValue(raw, ObjectNode.class);
        } catch (Exception e) {
            log.warn("配置分组 [{}] 解析失败，按空分组处理", group, e);
            return objectMapper.createObjectNode();
        }
    }

    private void writeGroup(Map<String, String> data, String group, ObjectNode node) {
        try {
            data.put(group, objectMapper.writeValueAsString(node));
        } catch (Exception e) {
            throw new IllegalStateException("配置分组 [" + group + "] 序列化失败", e);
        }
    }
}
