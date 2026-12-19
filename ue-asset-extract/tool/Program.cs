using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Objects.Core.Misc;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion.Textures;

// Profil de jeu, entièrement donné par l'environnement (voir SKILL.md) :
// un seul outil pour tous les jeux Unreal.
var PaksDirectory = Environment.GetEnvironmentVariable("PAKS_DIR")
    ?? throw new InvalidOperationException("PAKS_DIR manquant : dossier des .pak/.utoc du jeu");
var AesKey = Environment.GetEnvironmentVariable("PAKS_AES") ?? "none";
var GameVersion = Environment.GetEnvironmentVariable("PAKS_EGAME") is { } raw
    && Enum.TryParse<EGame>(raw, out var parsed)
    ? parsed
    : throw new InvalidOperationException("PAKS_EGAME manquant ou inconnu (GAME_UE5_4, GAME_TowerOfFantasy…)");

var mode = args.Length > 0 ? args[0] : "list";
var filter = args.Length > 1 ? args[1] : "";
var outputDirectory = args.Length > 2 ? args[2] : Path.Combine(Environment.CurrentDirectory, "out");

// PAKS_RECURSIVE=1 : lit aussi les sous-dossiers (7DS Origin range l'essentiel
// de ses paks dans Saved\PersistentDownloadDir\PakCache, hors de Content\Paks).
var searchOption = Environment.GetEnvironmentVariable("PAKS_RECURSIVE") == "1"
    ? SearchOption.AllDirectories
    : SearchOption.TopDirectoryOnly;
var provider = new DefaultFileProvider(
    PaksDirectory,
    searchOption,
    new VersionContainer(GameVersion));

// Fichier de correspondances .usmap, indispensable aux jeux dont les assets
// sont « sans version » (Neverness to Everness, par exemple).
var usmap = Environment.GetEnvironmentVariable("PAKS_USMAP");
if (!string.IsNullOrWhiteSpace(usmap) && File.Exists(usmap))
    provider.MappingsContainer = new CUE4Parse.MappingsProvider.Usmap.FileUsmapTypeMappingsProvider(usmap);

// NTE déclare certaines tables avec une *classe* comme modèle de ligne
// (StaticItemData) ; le lecteur standard de CUE4Parse les rend alors vides.
// On le remplace, pour NTE seulement, par un lecteur qui lit chaque ligne
// avec le schéma nommé du .usmap, classe ou structure.
if (GameVersion.ToString().StartsWith("GAME_NevernessToEverness"))
    CUE4Parse.UE4.Assets.ObjectTypeRegistry.RegisterClass("DataTable", typeof(NteDataTable));

provider.Initialize();

// Certains jeux chiffrent chaque pakchunk avec sa propre cle, indexee par
// GUID. Un fichier de cles au format FModel les couvre toutes ; a defaut on
// retombe sur l'unique cle du profil.
var keyFile = Environment.GetEnvironmentVariable("PAKS_KEYS");
if (!string.IsNullOrWhiteSpace(keyFile) && File.Exists(keyFile))
{
    var doc = Newtonsoft.Json.Linq.JObject.Parse(File.ReadAllText(keyFile));
    var main = doc["mainKey"]?.ToString();
    if (!string.IsNullOrWhiteSpace(main))
        provider.SubmitKey(new FGuid(), new FAesKey(main));

    var dynamic = 0;
    foreach (var entry in doc["dynamicKeys"] ?? new Newtonsoft.Json.Linq.JArray())
    {
        var guid = entry["guid"]?.ToString();
        var key = entry["key"]?.ToString();
        if (string.IsNullOrWhiteSpace(guid) || string.IsNullOrWhiteSpace(key)) continue;
        try { provider.SubmitKey(new FGuid(guid), new FAesKey(key)); dynamic++; }
        catch { /* Une cle perimee ne doit pas empecher les autres. */ }
    }
    Console.WriteLine($"Cles soumises : 1 principale + {dynamic} dynamiques");
}
else if (AesKey == "none")
{
    // Jeu dont seuls les conteneurs IoStore servent et ne sont pas chiffres
    // (Mongil: Star Dive) : on monte sans cle, les .pak chiffres restent de cote.
    provider.Mount();
}
else
{
    provider.SubmitKey(new FGuid(), new FAesKey(AesKey));
}

provider.PostMount();

Console.WriteLine($"Jeu : {GameVersion} — {PaksDirectory}");
Console.WriteLine($"Fichiers montes : {provider.Files.Count}");

if (mode == "schema")
{
    // Schéma d'une classe ou structure du .usmap, super-types compris, dans
    // l'ordre des index (celui de la sérialisation sans version).
    var mappings = provider.MappingsForGame;
    string Describe(CUE4Parse.MappingsProvider.PropertyType pt) =>
        pt.Type + (pt.StructType != null ? $"<{pt.StructType}>" : "") + (pt.EnumName != null ? $"<{pt.EnumName}>" : "")
        + (pt.InnerType != null ? $"[{Describe(pt.InnerType)}]" : "") + (pt.ValueType != null ? $"->{Describe(pt.ValueType)}" : "");
    if (filter.StartsWith("enum:"))
    {
        // Valeurs d'une énumération : « schema enum:EItemQuality ».
        foreach (var kv in mappings!.Enums[filter[5..]])
            Console.WriteLine($"{kv.Key,4} {kv.Value}");
        return;
    }
    var name = filter;
    var chain = new List<CUE4Parse.MappingsProvider.Struct>();
    while (name != null && mappings!.Types.TryGetValue(name, out var st)) { chain.Insert(0, st); name = st.SuperType; }
    var offset = 0;
    foreach (var st in chain)
    {
        Console.WriteLine($"== {st.Name} (super {st.SuperType}) count={st.PropertyCount}");
        foreach (var kv in st.Properties.OrderBy(k => k.Key))
            Console.WriteLine($"{offset + kv.Key,4} {kv.Value.Name} : {Describe(kv.Value.MappingType)}" + (kv.Value.ArraySize > 1 ? $" x{kv.Value.ArraySize}" : ""));
        offset += st.PropertyCount;
    }
    return;
}

if (mode == "stats")
{
    var all = provider.Files.Keys;

    Console.WriteLine();
    Console.WriteLine("=== extensions ===");
    foreach (var group in all
        .GroupBy(f => Path.GetExtension(f).ToLowerInvariant())
        .OrderByDescending(g => g.Count())
        .Take(20))
    {
        Console.WriteLine($"  {group.Key,-14} {group.Count(),9}");
    }

    Console.WriteLine();
    Console.WriteLine("=== premier niveau sous Content ===");
    foreach (var group in all
        .Where(f => f.Contains("/Content/"))
        .Select(f =>
        {
            var tail = f.Split("/Content/")[1].Split('/');
            return tail.Length > 1 ? tail[0] : "(racine)";
        })
        .GroupBy(x => x)
        .OrderByDescending(g => g.Count())
        .Take(25))
    {
        Console.WriteLine($"  {group.Key,-30} {group.Count(),8}");
    }
    return;
}

var matches = provider.Files.Keys
    .Where(path => path.Contains(filter, StringComparison.OrdinalIgnoreCase))
    .OrderBy(path => path)
    .ToList();

Console.WriteLine($"Correspondances pour « {filter} » : {matches.Count}");

if (mode == "list")
{
    foreach (var path in matches.Take(400)) Console.WriteLine(path);
    // Liste complète dans un fichier : la console s'arrête à 400 lignes.
    Directory.CreateDirectory(outputDirectory);
    File.WriteAllLines(Path.Combine(outputDirectory, "list.txt"), matches);
    return;
}

if (mode == "urls")
{
    // Toute URL, tout protocole. Les FString d'Unreal sont tantôt en ASCII,
    // tantôt en UTF-16LE : rater la seconde passe fait manquer la moitié des
    // chaînes, souvent les plus intéressantes (elles viennent des outils).
    var pattern = new System.Text.RegularExpressions.Regex(
        @"[a-zA-Z][a-zA-Z0-9+.\-]{1,15}://[^\s""'<>\\\)\]\}\x00-\x1f]{3,300}",
        System.Text.RegularExpressions.RegexOptions.Compiled);

    var targets = provider.Files.Keys
        .Where(f => f.Contains(filter, StringComparison.OrdinalIgnoreCase))
        // Les .ubulk ne portent que des pixels, jamais de chaîne.
        .Where(f => !f.EndsWith(".ubulk", StringComparison.OrdinalIgnoreCase))
        .ToList();

    Console.WriteLine($"Fichiers a scanner : {targets.Count}");

    var hits = new System.Collections.Concurrent.ConcurrentBag<(string File, string Url)>();
    var scanned = 0;
    var unreadable = 0;

    Parallel.ForEach(targets, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, path =>
    {
        try
        {
            var bytes = provider.SaveAsset(path);
            if (bytes.Length == 0 || bytes.Length > 64 * 1024 * 1024) return;

            var ascii = System.Text.Encoding.Latin1.GetString(bytes);
            foreach (System.Text.RegularExpressions.Match m in pattern.Matches(ascii))
                hits.Add((path, m.Value));

            var utf16 = System.Text.Encoding.Unicode.GetString(bytes);
            foreach (System.Text.RegularExpressions.Match m in pattern.Matches(utf16))
                hits.Add((path, m.Value));
        }
        catch { Interlocked.Increment(ref unreadable); }
        finally
        {
            var done = Interlocked.Increment(ref scanned);
            if (done % 50000 == 0) Console.WriteLine($"  … {done}/{targets.Count} — {hits.Count} occurrences");
        }
    });

    var rows = hits.Distinct().OrderBy(h => h.Url).ToList();
    Directory.CreateDirectory(outputDirectory);
    var report = Path.Combine(outputDirectory, "urls.tsv");
    File.WriteAllLines(report, rows.Select(r => $"{r.Url}\t{r.File}"));

    Console.WriteLine($"\nScannes : {scanned} — illisibles : {unreadable}");
    Console.WriteLine($"URL distinctes : {rows.Select(r => r.Url).Distinct().Count()} dans {rows.Select(r => r.File).Distinct().Count()} fichiers");
    Console.WriteLine($"Rapport : {report}\n");

    Console.WriteLine("=== protocoles ===");
    foreach (var g in rows.Select(r => r.Url.Split("://")[0].ToLowerInvariant())
                          .GroupBy(x => x).OrderByDescending(g => g.Count()))
        Console.WriteLine($"  {g.Key,-14} {g.Count(),7}");

    Console.WriteLine("\n=== hotes les plus frequents ===");
    foreach (var g in rows.Select(r => r.Url.Split("://")[1].Split('/')[0].ToLowerInvariant())
                          .GroupBy(x => x).OrderByDescending(g => g.Count()).Take(40))
        Console.WriteLine($"  {g.Key,-48} {g.Count(),6}");
    return;
}

if (mode == "json")
{
    // Sérialise les exports du premier .uasset retenu, comme le fait FModel.
    var asset = matches.FirstOrDefault(p => p.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase));
    if (asset is null) { Console.WriteLine("aucun .uasset"); return; }
    Console.WriteLine($"--- {asset}");
    var pkg = provider.LoadPackage(asset);
    var json = Newtonsoft.Json.JsonConvert.SerializeObject(
        pkg.GetExports(), Newtonsoft.Json.Formatting.Indented);
    // JSON complet dans un fichier, aperçu dans la console.
    Directory.CreateDirectory(outputDirectory);
    var jsonPath = Path.Combine(outputDirectory, Path.GetFileNameWithoutExtension(asset) + ".json");
    File.WriteAllText(jsonPath, json);
    Console.WriteLine($"JSON complet : {jsonPath} ({json.Length} caractères)");
    Console.WriteLine(json.Length > 4000 ? json[..4000] + "\n… (tronqué)" : json);
    return;
}

if (mode == "jsonlist")
{
    // Filtre = fichier texte, un chemin d'asset par ligne. Un seul montage des
    // paks pour toute la liste ; les assets absents de ces paks sont signalés.
    Directory.CreateDirectory(outputDirectory);
    foreach (var line in File.ReadAllLines(filter))
    {
        var path = line.Trim();
        if (path.Length == 0 || path.StartsWith('#')) continue;
        if (!provider.Files.ContainsKey(path)) { Console.WriteLine($"  ABSENT {path}"); continue; }
        try
        {
            var exports = provider.LoadPackage(path).GetExports();
            var json = Newtonsoft.Json.JsonConvert.SerializeObject(exports, Newtonsoft.Json.Formatting.Indented);
            var jsonPath = Path.Combine(outputDirectory, Path.GetFileNameWithoutExtension(path) + ".json");
            File.WriteAllText(jsonPath, json);
            Console.WriteLine($"  OK {path} ({json.Length} caractères)");
        }
        catch (Exception ex)
        {
            Console.WriteLine($"  ECHEC {path} : {ex.GetType().Name} {ex.Message}");
        }
    }
    return;
}

if (mode == "grep")
{
    // Fichiers dont les octets contiennent GREP_NEEDLE (ASCII ou UTF-16LE).
    var needle = Environment.GetEnvironmentVariable("GREP_NEEDLE") ?? "";
    var ascii = System.Text.Encoding.Latin1.GetBytes(needle);
    var utf16 = System.Text.Encoding.Unicode.GetBytes(needle);
    var found = new System.Collections.Concurrent.ConcurrentBag<string>();
    var targets = matches.Where(f => !f.EndsWith(".ubulk", StringComparison.OrdinalIgnoreCase)
                                  && !f.EndsWith(".wem", StringComparison.OrdinalIgnoreCase)
                                  && !f.EndsWith(".bnk", StringComparison.OrdinalIgnoreCase)).ToList();
    Console.WriteLine($"Recherche de « {needle} » dans {targets.Count} fichiers");
    Parallel.ForEach(targets, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, path =>
    {
        try
        {
            var bytes = provider.SaveAsset(path);
            if (bytes.AsSpan().IndexOf(ascii) >= 0 || bytes.AsSpan().IndexOf(utf16) >= 0) found.Add(path);
        }
        catch { }
    });
    foreach (var path in found.OrderBy(p => p).Take(200)) Console.WriteLine(path);
    Console.WriteLine($"Trouves : {found.Count}");
    return;
}

if (mode == "locres")
{
    // Traductions d'une langue (filtre = code ELanguage : English, French…), en JSON.
    // Filtre = nom ELanguage (English, French…) ou code de culture du jeu (zh-Hans…).
    string language = filter;
    int count;
    if (Enum.TryParse<CUE4Parse.UE4.Versions.ELanguage>(filter, out var lang)) { count = provider.LoadLocalization(lang); language = lang.ToString(); }
    else count = provider.LoadLocalization(filter);
    Console.WriteLine($"Langue {language} : {count} chaines");
    Directory.CreateDirectory(outputDirectory);
    var outPath = Path.Combine(outputDirectory, $"locres-{language}.json");
    // Le dictionnaire des traductions : InternationalizationDictionary, dont on
// sérialise le premier membre de type dictionnaire.
var intl = provider.GetType().GetProperties().FirstOrDefault(p => p.PropertyType.Name == "InternationalizationDictionary")?.GetValue(provider);
object table = null;
if (intl is not null)
{
    foreach (var member in intl.GetType().GetProperties(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance))
    {
        Console.WriteLine($"  {member.Name} : {member.PropertyType.Name}");
        if (table is null && member.PropertyType.Name.Contains("Dictionary") && member.GetIndexParameters().Length == 0) table = member.GetValue(intl);
    }
    foreach (var field in intl.GetType().GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance))
    {
        Console.WriteLine($"  champ {field.Name} : {field.FieldType.Name}");
        if (table is null && field.FieldType.Name.Contains("Dictionary")) table = field.GetValue(intl);
    }
}
// L'objet est lui-même un dictionnaire espace de noms → (clé → texte).
var dump = new SortedDictionary<string, SortedDictionary<string, string>>();
if (intl is System.Collections.IEnumerable entries)
    foreach (var entry in entries)
    {
        var kv = entry.GetType();
        var ns = kv.GetProperty("Key")?.GetValue(entry)?.ToString() ?? "";
        var inner = kv.GetProperty("Value")?.GetValue(entry) as System.Collections.IEnumerable;
        var bucket = dump.TryGetValue(ns, out var existing) ? existing : dump[ns] = new SortedDictionary<string, string>();
        if (inner is null) continue;
        foreach (var pair in inner)
        {
            var pk = pair.GetType();
            bucket[pk.GetProperty("Key")?.GetValue(pair)?.ToString() ?? ""] = pk.GetProperty("Value")?.GetValue(pair)?.ToString() ?? "";
        }
    }
Console.WriteLine($"Espaces de noms : {dump.Count}, textes : {dump.Values.Sum(b => b.Count)}");
File.WriteAllText(outPath, Newtonsoft.Json.JsonConvert.SerializeObject(dump, Newtonsoft.Json.Formatting.Indented));
    Console.WriteLine($"Ecrit : {outPath}");
    return;
}

if (mode == "exportlist")
{
    // Filtre = fichier TSV « destination relative <TAB> chemin de l'asset ».
    // Chaque texture trouvée dans ces paks est écrite en PNG sous outputDirectory.
    int done = 0, missing = 0, errors = 0;
    foreach (var line in File.ReadAllLines(filter))
    {
        var parts = line.Split('\t');
        if (parts.Length < 2) continue;
        var destination = Path.Combine(outputDirectory, parts[0] + ".png");
        if (!provider.Files.ContainsKey(parts[1])) { missing++; continue; }
        try
        {
            var texture = provider.LoadPackage(parts[1]).GetExports().OfType<UTexture2D>().FirstOrDefault();
            var decoded = texture?.Decode(ETexturePlatform.DesktopMobile);
            if (decoded is null) { errors++; continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            File.WriteAllBytes(destination, decoded.Encode(ETextureFormat.Png, false, out _));
            done++;
        }
        catch (Exception ex)
        {
            errors++;
            Console.WriteLine($"  ECHEC {parts[1]} : {ex.GetType().Name}");
        }
    }
    Console.WriteLine($"Exportes : {done} — absents de ces paks : {missing} — echecs : {errors}");
    return;
}

if (mode == "dump")
{
    // Écrit l'octet brut de chaque fichier retenu, sans tenter de le décoder.
    Directory.CreateDirectory(outputDirectory);
    var written = 0;
    foreach (var path in matches)
    {
        try
        {
            var bytes = provider.SaveAsset(path);
            var name = path.Replace('/', '_');
            File.WriteAllBytes(Path.Combine(outputDirectory, name), bytes);
            written++;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"  ECHEC {path} : {ex.GetType().Name}");
        }
    }
    Console.WriteLine($"Ecrits : {written} vers {outputDirectory}");
    return;
}

if (mode == "rawtex")
{
    // Décodage sans fichier de correspondances (.usmap) : les propriétés de la
    // texture sont ignorées, on lit directement l'en-tête des pixels
    // (largeur, hauteur, « PF_… ») puis le bloc de la plus grande mip, suivi
    // dans le fichier de ses dimensions (largeur, hauteur, 1). Écrit pour
    // 7DS Origin, dont aucun .usmap n'est public.
    Directory.CreateDirectory(outputDirectory);
    // Décodeur BC natif : la copie téléchargée par FModel suffit (DETEX_DLL pour un autre chemin).
    CUE4Parse_Conversion.Textures.BC.DetexHelper.Initialize(Environment.GetEnvironmentVariable("DETEX_DLL")
        ?? throw new InvalidOperationException("DETEX_DLL manquant : chemin de Detex.dll (dossier .data de FModel)"));
    int decodedCount = 0, skipped = 0;
    // Paquets IoStore (Mongil: Star Dive) : pas de .uexp, les exports et les
    // pixels inline sont dans le .uasset.
    var rawSources = matches.Where(p => p.EndsWith(".uexp", StringComparison.OrdinalIgnoreCase)
        || (p.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase)
            && !provider.Files.ContainsKey(Path.ChangeExtension(p, ".uexp"))));
    foreach (var path in rawSources)
    {
        try
        {
            var bytes = provider.SaveAsset(path);
            // Premier « PF_ » qui soit l'en-tete des pixels : une FString (longueur
            // plausible) precedee de dimensions plausibles. Dans un paquet IoStore,
            // la table des noms porte aussi « PF_BC7 », sans ces deux marques.
            var marker = System.Text.Encoding.ASCII.GetBytes("PF_");
            var at = IndexOfBytes(bytes, marker, 0);
            while (at >= 16)
            {
                var candidateLength = BitConverter.ToInt32(bytes, at - 4);
                var candidateWidth = BitConverter.ToInt32(bytes, at - 16);
                var candidateHeight = BitConverter.ToInt32(bytes, at - 12);
                if (candidateLength is > 3 and < 32 && candidateWidth is > 0 and <= 16384 && candidateHeight is > 0 and <= 16384) break;
                at = IndexOfBytes(bytes, marker, at + 1);
            }
            if (at < 16) { skipped++; continue; }
            var length = BitConverter.ToInt32(bytes, at - 4);
            var format = System.Text.Encoding.ASCII.GetString(bytes, at, length - 1);
            var width = BitConverter.ToInt32(bytes, at - 16);
            var height = BitConverter.ToInt32(bytes, at - 12);
            var expected = format switch
            {
                "PF_BC7" or "PF_DXT5" => width * height,
                "PF_DXT1" => width * height / 2,
                "PF_B8G8R8A8" => width * height * 4,
                _ => -1,
            };
            if (expected <= 0) { skipped++; Console.WriteLine($"  format {format} non pris en charge : {path}"); continue; }
            var sizes = BitConverter.GetBytes(width).Concat(BitConverter.GetBytes(height)).Concat(BitConverter.GetBytes(1)).ToArray();
            var end = IndexOfBytes(bytes, sizes, at + length);
            if (end < 0 || end - expected < at) { skipped++; Console.WriteLine($"  pixels hors du fichier (.ubulk) : {path}"); continue; }
            var data = bytes.AsSpan(end - expected, expected).ToArray();
            var bgra = format switch
            {
                "PF_BC7" => CUE4Parse_Conversion.Textures.BC.DetexHelper.DecodeDetexLinear(data, width, height, false,
                    CUE4Parse_Conversion.Textures.BC.DetexTextureFormat.DETEX_TEXTURE_FORMAT_BPTC, CUE4Parse_Conversion.Textures.BC.DetexPixelFormat.DETEX_PIXEL_FORMAT_BGRA8),
                "PF_DXT5" => CUE4Parse_Conversion.Textures.BC.DetexHelper.DecodeDetexLinear(data, width, height, false,
                    CUE4Parse_Conversion.Textures.BC.DetexTextureFormat.DETEX_TEXTURE_FORMAT_BC3, CUE4Parse_Conversion.Textures.BC.DetexPixelFormat.DETEX_PIXEL_FORMAT_BGRA8),
                "PF_DXT1" => CUE4Parse_Conversion.Textures.BC.DetexHelper.DecodeDetexLinear(data, width, height, false,
                    CUE4Parse_Conversion.Textures.BC.DetexTextureFormat.DETEX_TEXTURE_FORMAT_BC1, CUE4Parse_Conversion.Textures.BC.DetexPixelFormat.DETEX_PIXEL_FORMAT_BGRA8),
                _ => data,
            };
            using var bitmap = new SkiaSharp.SKBitmap(new SkiaSharp.SKImageInfo(width, height, SkiaSharp.SKColorType.Bgra8888, SkiaSharp.SKAlphaType.Unpremul));
            System.Runtime.InteropServices.Marshal.Copy(bgra, 0, bitmap.GetPixels(), bgra.Length);
            using var png = bitmap.Encode(SkiaSharp.SKEncodedImageFormat.Png, 100);
            File.WriteAllBytes(Path.Combine(outputDirectory, Path.GetFileNameWithoutExtension(path) + ".png"), png.ToArray());
            decodedCount++;
            Console.WriteLine($"  ok  {Path.GetFileNameWithoutExtension(path)}  {width}x{height} {format}");
        }
        catch (Exception ex)
        {
            skipped++;
            Console.WriteLine($"  ECHEC {path} : {ex.GetType().Name} {ex.Message}");
        }
    }
    Console.WriteLine($"Decodes : {decodedCount} — ignores : {skipped} — vers {outputDirectory}");
    return;
}

static int IndexOfBytes(byte[] haystack, byte[] needle, int from)
{
    for (var i = Math.Max(0, from); i <= haystack.Length - needle.Length; i++)
    {
        var match = true;
        for (var j = 0; j < needle.Length && match; j++) match = haystack[i + j] == needle[j];
        if (match) return i;
    }
    return -1;
}

Directory.CreateDirectory(outputDirectory);
int exported = 0, failed = 0;

foreach (var path in matches)
{
    if (!path.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase)) continue;
    try
    {
        var package = provider.LoadPackage(path);
        var texture = package.GetExports().OfType<UTexture2D>().FirstOrDefault();
        if (texture is null) { failed++; Console.WriteLine($"  vide  {path}"); continue; }

        var decoded = texture.Decode(ETexturePlatform.DesktopMobile);
        if (decoded is null) { failed++; continue; }

        var encoded = decoded.Encode(ETextureFormat.Png, false, out _);
        var name = Path.GetFileNameWithoutExtension(path) + ".png";
        File.WriteAllBytes(Path.Combine(outputDirectory, name), encoded);

        exported++;
        Console.WriteLine($"  ok  {name}  {decoded.Width}x{decoded.Height}");
    }
    catch (Exception ex)
    {
        failed++;
        Console.WriteLine($"  ECHEC {path} : {ex.GetType().Name} {ex.Message}");
    }
}

Console.WriteLine($"Exportes : {exported} — echecs : {failed} — vers {outputDirectory}");

/// <summary>
/// DataTable de NTE : propriétés de l'export, puis nombre de lignes, puis pour
/// chaque ligne son nom et ses valeurs (sérialisation sans version, schéma lu
/// dans le .usmap d'après le nom du modèle de ligne).
/// </summary>
public class NteDataTable : CUE4Parse.UE4.Assets.Exports.UObject
{
    public string RowStructName { get; private set; } = "";
    public Dictionary<string, CUE4Parse.UE4.Assets.Objects.FStructFallback> RowMap { get; } = new();
    public string RowError { get; private set; }
    public string RowDebug { get; private set; }

    public override void Deserialize(CUE4Parse.UE4.Assets.Readers.FAssetArchive Ar, long validPos)
    {
        base.Deserialize(Ar, validPos);
        var rowStruct = GetOrDefault<CUE4Parse.UE4.Objects.UObject.FPackageIndex>("RowStruct");
        RowStructName = rowStruct?.Name ?? "";
        var startPos = Ar.Position;
        var dumpDir = Environment.GetEnvironmentVariable("NTE_DT_DUMP");
        if (!string.IsNullOrEmpty(dumpDir))
        {
            // Octets bruts des lignes et table des noms, pour mettre au point le format hors de l'outil.
            Directory.CreateDirectory(dumpDir);
            Ar.Position = startPos;
            File.WriteAllBytes(Path.Combine(dumpDir, Name + ".rows.bin"), Ar.ReadBytes((int)(validPos - startPos)));
            Ar.Position = startPos;
            File.WriteAllLines(Path.Combine(dumpDir, Name + ".names.txt"), Owner!.NameMap.Select(n => n.Name));
            File.WriteAllText(Path.Combine(dumpDir, Name + ".struct.txt"), RowStructName);
            var imports = new List<string>();
            for (var i = 1; i <= 64; i++)
            {
                try { imports.Add($"-{i} {new CUE4Parse.UE4.Objects.UObject.FPackageIndex(Owner, -i).ResolvedObject?.GetFullName()}"); }
                catch (Exception e) { imports.Add($"-{i} !{e.GetType().Name}"); break; }
            }
            File.WriteAllLines(Path.Combine(dumpDir, Name + ".imports.txt"), imports);
        }
        try
        {
            var count = Ar.Read<int>();
            RowDebug = $"start={startPos} valid={validPos} count={count}";
            for (var i = 0; i < count; i++)
            {
                var rowName = Ar.ReadFName().Text;
                RowMap[rowName] = new CUE4Parse.UE4.Assets.Objects.FStructFallback(Ar, RowStructName);
            }
        }
        catch (Exception ex)
        {
            // Lignes lues jusqu'à l'erreur conservées ; l'erreur est exportée avec.
            RowError = $"{ex.GetType().Name} après {RowMap.Count} lignes : {ex.Message}";
            var errPos = Ar.Position;
            Ar.Position = startPos;
            var len = (int)Math.Min(256, validPos - startPos);
            RowDebug += $" err={errPos} hex={Convert.ToHexString(Ar.ReadBytes(len))}";
        }
    }

    protected override void WriteJson(Newtonsoft.Json.JsonWriter writer, Newtonsoft.Json.JsonSerializer serializer)
    {
        base.WriteJson(writer, serializer);
        writer.WritePropertyName("RowStructName");
        writer.WriteValue(RowStructName);
        if (RowDebug is not null && Environment.GetEnvironmentVariable("NTE_DT_DEBUG") == "1")
        {
            writer.WritePropertyName("RowDebug");
            writer.WriteValue(RowDebug);
        }
        if (RowError is not null)
        {
            writer.WritePropertyName("RowError");
            writer.WriteValue(RowError);
        }
        writer.WritePropertyName("Rows");
        serializer.Serialize(writer, RowMap);
    }
}
