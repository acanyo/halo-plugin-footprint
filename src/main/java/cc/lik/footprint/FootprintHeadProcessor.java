package cc.lik.footprint;

import cc.lik.footprint.dto.BaseConfig;
import lombok.RequiredArgsConstructor;
import org.pf4j.PluginWrapper;
import org.springframework.stereotype.Component;
import org.springframework.util.PropertyPlaceholderHelper;
import org.thymeleaf.context.ITemplateContext;
import org.thymeleaf.model.IModel;
import org.thymeleaf.model.IModelFactory;
import org.thymeleaf.processor.element.IElementModelStructureHandler;
import reactor.core.publisher.Mono;
import run.halo.app.theme.dialect.TemplateHeadProcessor;
import run.halo.app.theme.router.ModelConst;

import java.util.Properties;

@Component
@RequiredArgsConstructor
public class FootprintHeadProcessor implements TemplateHeadProcessor {

    static final PropertyPlaceholderHelper PROPERTY_PLACEHOLDER_HELPER =
        new PropertyPlaceholderHelper("${", "}");

    /**
     * 足迹页的 _templateId：只有渲染这个页面时才注入 3D 地球那一套资源。
     */
    private static final String FOOTPRINT_TEMPLATE_ID = "plugin:footprint:footprints";

    /**
     * 足迹页特有的模型字段，作为 _templateId 没有透传时的第二道判据。
     */
    private static final String FOOTPRINT_MODEL_KEY = "footprints";
    private static final String TRAVEL_WALL_DIRECT_KEY = "travelWallDirect";
    private static final String GROUPS_DIRECT_KEY = "groupsDirect";
    private static final String GROUPS_MAP_REQUEST_KEY = "groupsMapRequest";

    private final PluginWrapper pluginWrapper;

    @Override
    public Mono<Void> process(ITemplateContext context, IModel model,
        IElementModelStructureHandler structureHandler) {
        // 这里输出的资源全部只服务于足迹页（2D 老页面 + 3D 地球 + 票根字体），
        // 而 Head 处理器是全局注入点：先确认当前渲染的就是足迹页，别的页面一个字节都不输出。
        if (!isFootprintPage(context)) {
            return Mono.empty();
        }
        if (Boolean.TRUE.equals(context.getVariable(TRAVEL_WALL_DIRECT_KEY))) {
            return Mono.empty();
        }

        final IModelFactory modelFactory = context.getModelFactory();

        Properties properties = new Properties();
        properties.setProperty("version", pluginWrapper.getDescriptor().getVersion());

        if (Boolean.TRUE.equals(context.getVariable(GROUPS_DIRECT_KEY))) {
            String groupsScript = PROPERTY_PLACEHOLDER_HELPER.replacePlaceholders("""
                <!-- footprint groups direct start -->
                <link rel="stylesheet" type="text/css" href="/plugins/footprint/assets/static/font/result.css?version=${version}" />
                <link rel="stylesheet" type="text/css" href="/plugins/footprint/assets/static/css/groups-direct.css?version=${version}" />
                <script defer type="text/javascript" src="/plugins/footprint/assets/static/js/groups-direct.js?version=${version}"></script>
                <!-- footprint groups direct end -->
                """, properties);
            model.add(modelFactory.createText(groupsScript));
            return Mono.empty();
        }

        String legacyScript = PROPERTY_PLACEHOLDER_HELPER.replacePlaceholders("""
            <!-- footprint start -->
            <link rel="stylesheet" type="text/css" href="/plugins/footprint/assets/static/css/footprint.css?version=${version}" />
            <link rel="stylesheet" type="text/css" href="/plugins/footprint/assets/static/font/result.css?version=${version}" />
            <script type="text/javascript" src="/plugins/footprint/assets/static/js/footprint.js?version=${version}"></script>
            <!-- footprint end -->
            """, properties);

        model.add(modelFactory.createText(legacyScript));

        // 3D 地球那套：版本号统一取插件版本（gradle.properties 的 version），
        // 升级插件即自动失效缓存，不用再手改模板里的 v1xx。
        // 用 defer 是因为 Head 处理器只能写进 <head>，而这两个脚本必须在 DOM 就绪后执行。
        String globeScript = PROPERTY_PLACEHOLDER_HELPER.replacePlaceholders("""
            <!-- footprint globe start -->
            <link rel="stylesheet" type="text/css" href="/plugins/footprint/assets/static/css/travel-memory.css?version=${version}" />
            <script defer type="text/javascript" src="/plugins/footprint/assets/static/data/district-pinyin.js?version=${version}"></script>
            <script defer type="text/javascript" src="/plugins/footprint/assets/static/js/travel-memory.js?version=${version}"></script>
            <!-- footprint globe end -->
            """, properties);
        model.add(modelFactory.createText(globeScript));

        if (Boolean.TRUE.equals(context.getVariable(GROUPS_MAP_REQUEST_KEY))) {
            return Mono.empty();
        }
        if (!memoryShelfEnabled(context)) {
            return Mono.empty();
        }

        // 「世界这本书」书架。
        //
        // three.js 走 **ES module** 加载（不再是 UMD）：importmap 把裸标识符 three 指到
        // 本地 vendor 的 three.module.min.js，再由一个内联 module 把 THREE 与
        // RectAreaLightUniformsLib 一起装好、挂到 window 上。
        // 这样做的原因是 RectAreaLight（纸张面光）依赖 examples 里的
        // RectAreaLightUniformsLib，而 UMD 构建里没有它。
        //
        // memory-shelf.js 本身仍是普通脚本：它只等 window.THREE 出现，
        // 不参与模块图，避免把三千多行代码整体改造成 module。
        String bookshelfScript = PROPERTY_PLACEHOLDER_HELPER.replacePlaceholders("""
            <!-- footprint bookshelf start -->
            <link rel="stylesheet" type="text/css" href="/plugins/footprint/assets/static/css/memory-shelf.css?version=${version}" />
            <script type="importmap">
            {"imports":{"three":"/plugins/footprint/assets/static/vendor/three/three.module.min.js"}}
            </script>
            <script type="module">
            import * as THREE from 'three';
            import { RectAreaLightUniformsLib } from '/plugins/footprint/assets/static/vendor/three/RectAreaLightUniformsLib.js';
            import { RoundedBoxGeometry } from '/plugins/footprint/assets/static/vendor/three/RoundedBoxGeometry.js';
            RectAreaLightUniformsLib.init();
            window.THREE = THREE;
            // 封板用 three examples 里那个圆角盒（vendor 原样文件，未改一行）。
            // 注意：import * 得到的是**只读的模块命名空间**，往 THREE 上加属性会抛
            // TypeError（"Cannot assign to property ... of [object Module]"），
            // 所以单独挂一个全局量，由 memory-shelf.js 取用。
            window.THREE_RoundedBoxGeometry = RoundedBoxGeometry;
            </script>
            <script defer type="text/javascript" src="/plugins/footprint/assets/static/js/memory-shelf.js?version=${version}"></script>
            <!-- footprint bookshelf end -->
            """, properties);
        model.add(modelFactory.createText(bookshelfScript));
        return Mono.empty();
    }

    private boolean memoryShelfEnabled(ITemplateContext context) {
        Object settings = context.getVariable("settings");
        if (settings instanceof BaseConfig config) {
            return !Boolean.FALSE.equals(config.getEnableMemoryShelf());
        }
        return true;
    }

    /**
     * 判断当前渲染的是不是足迹页。
     *
     * <p>优先用 Halo 约定的 {@link ModelConst#TEMPLATE_ID}（由 FootprintRouter 写入），
     * 万一该变量没有透传到 Head 处理器的上下文，再用足迹页独有的模型字段兜底。</p>
     */
    private boolean isFootprintPage(ITemplateContext context) {
        if (FOOTPRINT_TEMPLATE_ID.equals(context.getVariable(ModelConst.TEMPLATE_ID))) {
            return true;
        }
        return context.getVariable(FOOTPRINT_MODEL_KEY) != null;
    }
}
