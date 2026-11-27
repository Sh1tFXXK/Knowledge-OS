// 积木默认画布：元概念与一级大类别积木（关键字、数据类型、面向对象、函数、Token）。
// 面向对象板块落地类 (Class)、属性 (Attribute)、实例对象 (Instance)、方法 (Method) 结构；
// 函数板块落地函数 (Function)、形参 (Parameters)、返回值 (Return Value)、实参 (Arguments)、作用域闭包结构；
// 配合方案 B 跨板块词法溯源与关键字/运算符语义协同。

export interface BlockItem {
  id: string;
  nodeId?: string;
  label: string;
  desc?: string;
  kind?: string;
  color: string;
  x: number;
  y: number;
  isContainer?: boolean;
  parentId?: string | null;
  childrenIds?: string[];
}

export interface BlockConnection {
  id: string;
  sourceBlockId: string;
  targetBlockId: string;
  label: string;
  color?: string;
}

export const PYTHON_CORE_ONTOLOGY_BLOCKS: BlockItem[] = [
  {
    "id": "cat_keywords",
    "nodeId": "k_py_n003",
    "label": "关键字",
    "desc": "Python 语法骨架与保留字 (35+)",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "kw_if",
    "nodeId": "k_py_n084",
    "label": "if",
    "desc": "条件分支；条件表达式；推导式过滤",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "kw_elif",
    "nodeId": "k_py_n077",
    "label": "elif",
    "desc": "if 之后的「否则如果」分支",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "kw_else",
    "nodeId": "k_py_n078",
    "label": "else",
    "desc": "最终分支；for/while/try 兜底",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "kw_match",
    "nodeId": "k_py_n099",
    "label": "match",
    "desc": "结构化模式匹配入口 (3.10+)",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "kw_case",
    "nodeId": "k_py_n100",
    "label": "case",
    "desc": "match 中的模式分支 (3.10+)",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 208,
    "isContainer": false
  },
  {
    "id": "kw_def",
    "nodeId": "k_py_n075",
    "label": "def",
    "desc": "定义函数或方法",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 299,
    "isContainer": false
  },
  {
    "id": "kw_return",
    "nodeId": "k_py_n094",
    "label": "return",
    "desc": "结束函数并返回结果",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 329,
    "isContainer": false
  },
  {
    "id": "kw_lambda",
    "nodeId": "k_py_n088",
    "label": "lambda",
    "desc": "定义匿名单行表达式函数",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 359,
    "isContainer": false
  },
  {
    "id": "kw_yield",
    "nodeId": "k_py_n098",
    "label": "yield",
    "desc": "生成器执行挂起产出",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 389,
    "isContainer": false
  },
  {
    "id": "kw_class",
    "nodeId": "k_py_n073",
    "label": "class",
    "desc": "定义类",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 418,
    "isContainer": false
  },
  {
    "id": "kw_del",
    "nodeId": "k_py_n076",
    "label": "del",
    "desc": "解除名字绑定或删除元素",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 448,
    "isContainer": false
  },
  {
    "id": "kw_try",
    "nodeId": "k_py_n095",
    "label": "try",
    "desc": "包裹可能发生异常的代码块",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 537,
    "isContainer": false
  },
  {
    "id": "kw_except",
    "nodeId": "k_py_n079",
    "label": "except",
    "desc": "捕获并处理指定异常",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 567,
    "isContainer": false
  },
  {
    "id": "kw_finally",
    "nodeId": "k_py_n080",
    "label": "finally",
    "desc": "无论如何必定执行的收尾",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 597,
    "isContainer": false
  },
  {
    "id": "kw_raise",
    "nodeId": "k_py_n093",
    "label": "raise",
    "desc": "主动抛出指定异常对象",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 627,
    "isContainer": false
  },
  {
    "id": "kw_assert",
    "nodeId": "k_py_n069",
    "label": "assert",
    "desc": "调试断言，假时抛 AssertionError",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 656,
    "isContainer": false
  },
  {
    "id": "kw_global",
    "nodeId": "k_py_n083",
    "label": "global",
    "desc": "声明变量归属模块全局作用域",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 748,
    "isContainer": false
  },
  {
    "id": "kw_nonlocal",
    "nodeId": "k_py_n089",
    "label": "nonlocal",
    "desc": "声明变量归属外层嵌套闭包作用域",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 778,
    "isContainer": false
  },
  {
    "id": "kw_for",
    "nodeId": "k_py_n081",
    "label": "for",
    "desc": "遍历可迭代对象；推导式循环",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "kw_while",
    "nodeId": "k_py_n096",
    "label": "while",
    "desc": "条件为真时执行循环",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "kw_break",
    "nodeId": "k_py_n072",
    "label": "break",
    "desc": "立即跳出当前循环",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "kw_continue",
    "nodeId": "k_py_n074",
    "label": "continue",
    "desc": "跳过当前轮进入下轮",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "kw_pass",
    "nodeId": "k_py_n092",
    "label": "pass",
    "desc": "占位空语句保持语法完整",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 208,
    "isContainer": false
  },
  {
    "id": "kw_import",
    "nodeId": "k_py_n085",
    "label": "import",
    "desc": "导入模块或包",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 299,
    "isContainer": false
  },
  {
    "id": "kw_from",
    "nodeId": "k_py_n082",
    "label": "from",
    "desc": "按需导入；异常链 from；yield from",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 329,
    "isContainer": false
  },
  {
    "id": "kw_as",
    "nodeId": "k_py_n068",
    "label": "as",
    "desc": "给导入/with/except 绑定别名",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 359,
    "isContainer": false
  },
  {
    "id": "kw_with",
    "nodeId": "k_py_n097",
    "label": "with",
    "desc": "进入上下文管理器 (__enter__/__exit__)",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 537,
    "isContainer": false
  },
  {
    "id": "kw_async",
    "nodeId": "k_py_n070",
    "label": "async",
    "desc": "声明异步协程函数或 async for/with",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 567,
    "isContainer": false
  },
  {
    "id": "kw_await",
    "nodeId": "k_py_n071",
    "label": "await",
    "desc": "挂起当前协程等待 Awaitable 完成",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 597,
    "isContainer": false
  },
  {
    "id": "kw_and",
    "nodeId": "k_py_n067",
    "label": "and",
    "desc": "逻辑与短路求值",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 748,
    "isContainer": false
  },
  {
    "id": "kw_or",
    "nodeId": "k_py_n091",
    "label": "or",
    "desc": "逻辑或短路求值",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 778,
    "isContainer": false
  },
  {
    "id": "kw_not",
    "nodeId": "k_py_n090",
    "label": "not",
    "desc": "逻辑非",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 807,
    "isContainer": false
  },
  {
    "id": "kw_in",
    "nodeId": "k_py_n086",
    "label": "in",
    "desc": "成员包含测试；for 分隔",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 837,
    "isContainer": false
  },
  {
    "id": "kw_is",
    "nodeId": "k_py_n087",
    "label": "is",
    "desc": "对象同一性内存地址比较",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 867,
    "isContainer": false
  },
  {
    "id": "kw_True",
    "nodeId": "k_py_n066",
    "label": "True",
    "desc": "布尔真值",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 897,
    "isContainer": false
  },
  {
    "id": "kw_False",
    "nodeId": "k_py_n064",
    "label": "False",
    "desc": "布尔假值",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 927,
    "isContainer": false
  },
  {
    "id": "kw_None",
    "nodeId": "k_py_n065",
    "label": "None",
    "desc": "空值全局单例",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 170,
    "y": 957,
    "isContainer": false
  },
  {
    "id": "kw_soft_underscore",
    "nodeId": "k_py_n101",
    "label": "_",
    "desc": "软关键字：case _ 通配；平时是普通名字，约定表示用不到的变量",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 807,
    "isContainer": false
  },
  {
    "id": "kw_soft_type",
    "nodeId": "k_py_n102",
    "label": "type",
    "desc": "软关键字：type X = ... 类型别名语句；平时仍是内置函数 type",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 837,
    "isContainer": false
  },
  {
    "id": "kw_soft_lazy",
    "nodeId": "k_py_n103",
    "label": "lazy",
    "desc": "软关键字：3.15 起写在 import 或 from 前表示延迟导入",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": 867,
    "isContainer": false
  },
  {
    "id": "cat_builtin_types",
    "nodeId": "k_py_builtin_types",
    "label": "数据类型",
    "desc": "Python 内置核心数据结构与单例类型 (17)",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "type_int",
    "nodeId": "k_py_n314",
    "label": "int",
    "desc": "任意精度整数，不受固定位数溢出限制",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "type_float",
    "nodeId": "k_py_n315",
    "label": "float",
    "desc": "双精度 IEEE 754 浮点数",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "type_complex",
    "nodeId": "k_py_n316",
    "label": "complex",
    "desc": "复数，由实部与虚部 j 组成",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "type_bool",
    "nodeId": "k_py_n317",
    "label": "bool",
    "desc": "布尔类型，int 的严格子类 (True/False)",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "type_set",
    "nodeId": "k_py_n325",
    "label": "set",
    "desc": "可变无序集合，元素唯一且可哈希",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 306,
    "isContainer": false
  },
  {
    "id": "type_frozenset",
    "nodeId": "k_py_n326",
    "label": "frozenset",
    "desc": "不可变集合，自身可哈希可作键",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 336,
    "isContainer": false
  },
  {
    "id": "type_dict",
    "nodeId": "k_py_n324",
    "label": "dict",
    "desc": "键值对哈希映射表，保证插入顺序",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": 365,
    "isContainer": false
  },
  {
    "id": "type_str",
    "nodeId": "k_py_n318",
    "label": "str",
    "desc": "不可变 Unicode 字符序列",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "type_bytes",
    "nodeId": "k_py_n319",
    "label": "bytes",
    "desc": "不可变 8 位字节序列",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "type_bytearray",
    "nodeId": "k_py_n320",
    "label": "bytearray",
    "desc": "可变字节序列",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "type_list",
    "nodeId": "k_py_n322",
    "label": "list",
    "desc": "动态可变数组，有序可容纳异构对象",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "type_tuple",
    "nodeId": "k_py_n323",
    "label": "tuple",
    "desc": "不可变序列，有序，用于记录与多值返回",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 208,
    "isContainer": false
  },
  {
    "id": "type_range",
    "nodeId": "k_py_n327",
    "label": "range",
    "desc": "惰性不可变等差整数序列，节省内存",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 238,
    "isContainer": false
  },
  {
    "id": "type_NoneType",
    "nodeId": "k_py_x04",
    "label": "NoneType (None)",
    "desc": "None 的类型；唯一实例是 None",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 306,
    "isContainer": false
  },
  {
    "id": "type_slice",
    "nodeId": "k_py_n328",
    "label": "slice",
    "desc": "切片对象 [start:stop:step]",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 336,
    "isContainer": false
  },
  {
    "id": "type_object",
    "nodeId": "k_py_n329",
    "label": "object",
    "desc": "Python 所有新式类的终极基类",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 365,
    "isContainer": false
  },
  {
    "id": "type_type",
    "nodeId": "k_py_n333",
    "label": "type",
    "desc": "所有类的元类，类本身的构建器",
    "kind": "type",
    "color": "#3b82f6",
    "x": 500,
    "y": 395,
    "isContainer": false
  },
  {
    "id": "cat_data_model",
    "nodeId": "k_py_data_model",
    "label": "面向对象",
    "desc": "类、对象实例、属性与方法契约体系",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "oop_class",
    "nodeId": "k_py_n254",
    "label": "类 (Class)",
    "desc": "对象的蓝图、类命名空间与方法集合 (class)",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "oop_attribute",
    "nodeId": "k_py_n256",
    "label": "属性 (Attribute)",
    "desc": "类属性与实例属性，对象的内部状态数据",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 125,
    "isContainer": false
  },
  {
    "id": "oop_instance",
    "nodeId": "k_py_n255",
    "label": "实例 / 对象 (Instance)",
    "desc": "调用类实例化创建的具体个体",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 161,
    "isContainer": false
  },
  {
    "id": "model_identity",
    "label": "身份 (Identity)",
    "desc": "全局唯一内存编号 id(obj)，生命周期不变",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 198,
    "isContainer": false
  },
  {
    "id": "model_type",
    "label": "类型 (Type)",
    "desc": "定义支持的操作空间 type(obj)",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 228,
    "isContainer": false
  },
  {
    "id": "model_value",
    "label": "值 (Value)",
    "desc": "实际数据内容 (可变/不可变)",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 258,
    "isContainer": false
  },
  {
    "id": "oop_inheritance",
    "label": "继承 (Inheritance)",
    "desc": "子类复用并扩展单个父类的属性与方法",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 299,
    "isContainer": false
  },
  {
    "id": "oop_multi_inheritance",
    "label": "多继承 (Multiple Inheritance)",
    "desc": "一个子类同时继承多个基类，依赖 MRO 解决查找顺序",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 718,
    "isContainer": false
  },
  {
    "id": "oop_mro",
    "label": "MRO (方法解析顺序)",
    "desc": "C3 线性化算法决定多继承体系下的属性与方法查找顺序",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 329,
    "isContainer": false
  },
  {
    "id": "oop_super",
    "label": "super()",
    "desc": "返回代理对象，沿 MRO 链委托调用父类或兄弟类方法",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 359,
    "isContainer": false
  },
  {
    "id": "oop_duck_typing",
    "label": "鸭子类型",
    "desc": "关注对象具备的行为与方法，而不要求显式继承特定基类",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 389,
    "isContainer": false
  },
  {
    "id": "oop_abc",
    "label": "抽象基类 (ABC)",
    "desc": "定义抽象方法契约，未实现抽象方法的子类禁止实例化",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 418,
    "isContainer": false
  },
  {
    "id": "oop_dict",
    "label": "__dict__",
    "desc": "存储类或实例动态属性的底层命名空间字典",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 448,
    "isContainer": false
  },
  {
    "id": "oop_slots",
    "label": "__slots__",
    "desc": "声明固定实例属性列表，禁用 __dict__ 以大幅节省内存",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 478,
    "isContainer": false
  },
  {
    "id": "oop_descriptor",
    "label": "描述符 (Descriptor)",
    "desc": "实现 __get__ / __set__ / __delete__ 拦截并接管属性访问",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 508,
    "isContainer": false
  },
  {
    "id": "oop_property",
    "label": "property",
    "desc": "基于描述符将方法封装为受控的只读或读写属性",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 538,
    "isContainer": false
  },
  {
    "id": "oop_metaclass",
    "label": "元类 (Metaclass)",
    "desc": "创建类的类，在类定义阶段拦截并定制类对象的生成",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 568,
    "isContainer": false
  },
  {
    "id": "oop_init_subclass",
    "label": "__init_subclass__",
    "desc": "子类继承父类时自动触发的类级初始化钩子",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 598,
    "isContainer": false
  },
  {
    "id": "oop_name_mangling",
    "label": "名称改写 (__attr)",
    "desc": "双下划线私有属性自动改写为 _ClassName__attr 避免子类冲突",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 628,
    "isContainer": false
  },
  {
    "id": "oop_dataclass",
    "label": "dataclass",
    "desc": "基于类型注解自动生成 __init__、__repr__、__eq__ 的数据类",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 658,
    "isContainer": false
  },
  {
    "id": "oop_enum",
    "label": "Enum (枚举类)",
    "desc": "命名常量集合，枚举成员为单例且不可变",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": 688,
    "isContainer": false
  },
  {
    "id": "oop_method",
    "nodeId": "k_1784169555803_adzqks",
    "label": "方法 (Method)",
    "desc": "定义在类体中的行为，与类或实例绑定的函数",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "method_instance",
    "nodeId": "k_py_n260",
    "label": "实例方法 (self)",
    "desc": "首个参数绑定当前实例 (self)",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 125,
    "isContainer": false
  },
  {
    "id": "method_class",
    "nodeId": "k_py_n261",
    "label": "类方法 (@classmethod)",
    "desc": "首个参数绑定类本身 (cls)",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 155,
    "isContainer": false
  },
  {
    "id": "method_static",
    "nodeId": "k_py_n262",
    "label": "静态方法 (@staticmethod)",
    "desc": "无默认绑定的普通函数封装在类中",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 185,
    "isContainer": false
  },
  {
    "id": "method_init",
    "nodeId": "k_py_n241",
    "label": "构造初始化 (__init__)",
    "desc": "实例创建后的属性绑定与初始化",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 214,
    "isContainer": false
  },
  {
    "id": "method_magic",
    "label": "魔术协议方法",
    "desc": "双下划线特殊方法协议 (__xxx__)",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 244,
    "isContainer": false
  },
  {
    "id": "magic_new",
    "label": "__new__",
    "desc": "真正分配内存并创建实例的方法",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 281,
    "isContainer": false
  },
  {
    "id": "magic_del",
    "label": "__del__",
    "desc": "垃圾回收销毁前调用的析构器",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 311,
    "isContainer": false
  },
  {
    "id": "magic_str",
    "label": "__str__",
    "desc": "用户友好可读字符串表示",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 341,
    "isContainer": false
  },
  {
    "id": "magic_repr",
    "label": "__repr__",
    "desc": "官方调试无歧义字符串表示",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 371,
    "isContainer": false
  },
  {
    "id": "magic_len",
    "label": "__len__",
    "desc": "len(obj) 返回容器长度",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 401,
    "isContainer": false
  },
  {
    "id": "magic_getitem",
    "label": "__getitem__",
    "desc": "obj[key] 读取下标或键",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 431,
    "isContainer": false
  },
  {
    "id": "magic_setitem",
    "label": "__setitem__",
    "desc": "obj[key] = val 赋值",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 461,
    "isContainer": false
  },
  {
    "id": "magic_iter",
    "label": "__iter__",
    "desc": "返回迭代器对象",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 491,
    "isContainer": false
  },
  {
    "id": "magic_next",
    "label": "__next__",
    "desc": "迭代提取下个元素",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 520,
    "isContainer": false
  },
  {
    "id": "magic_enter",
    "label": "__enter__",
    "desc": "with 进入时触发并绑定变量",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 550,
    "isContainer": false
  },
  {
    "id": "magic_exit",
    "label": "__exit__",
    "desc": "离开 with 块时收尾清理",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 580,
    "isContainer": false
  },
  {
    "id": "magic_call",
    "label": "__call__",
    "desc": "实例像函数一样 obj(...) 调用",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 610,
    "isContainer": false
  },
  {
    "id": "magic_getattr",
    "label": "__getattr__",
    "desc": "属性查找失败时的兜底机制",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 640,
    "isContainer": false
  },
  {
    "id": "magic_setattr",
    "label": "__setattr__",
    "desc": "属性赋值拦截",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 880,
    "y": 670,
    "isContainer": false
  },
  {
    "id": "cat_functions_scope",
    "nodeId": "k_py_functions_scope",
    "label": "函数",
    "desc": "函数抽象、形参规格、返回值与作用域闭包",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "func_function",
    "nodeId": "k_py_n236",
    "label": "函数 (Function)",
    "desc": "可调用的第一型计算对象 (def / lambda)",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "func_param",
    "nodeId": "k_py_n237",
    "label": "形参 (Parameters)",
    "desc": "函数/方法声明时定义的输入形参槽位与规范",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 136,
    "isContainer": false
  },
  {
    "id": "func_return",
    "nodeId": "k_py_n247",
    "label": "返回值 (Return Value)",
    "desc": "函数/方法执行结束由 return 导出的计算结果，默认 None",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 183,
    "isContainer": false
  },
  {
    "id": "func_argument",
    "nodeId": "k_py_n238",
    "label": "实参 (Arguments)",
    "desc": "调用时真正传入的参数值或对象",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 231,
    "isContainer": false
  },
  {
    "id": "func_scope",
    "nodeId": "k_py_n226",
    "label": "作用域 (Scope)",
    "desc": "LEGB 名称查找链与可见性边界",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 278,
    "isContainer": false
  },
  {
    "id": "mech_generator",
    "label": "生成器函数 (yield)",
    "desc": "含 yield 表达式的函数，执行时返回生成器迭代器",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 326,
    "isContainer": false
  },
  {
    "id": "func_closure",
    "label": "闭包 (Closure)",
    "desc": "内层函数捕获并持久化外层自由变量的词法环境",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1080,
    "y": 363,
    "isContainer": false
  },
  {
    "id": "param_args",
    "nodeId": "k_py_n242",
    "label": "*args (位置参数收集)",
    "desc": "收集多余的位置实参并打包为元组",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "param_kwargs",
    "nodeId": "k_py_n243",
    "label": "**kwargs (关键字参数收集)",
    "desc": "收集多余的关键字实参并打包为字典",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "param_default",
    "nodeId": "k_py_n241",
    "label": "默认值参数 (default)",
    "desc": "参数省略时自动使用的缺省值",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "param_pos_only",
    "nodeId": "k_py_n244",
    "label": "仅限位置参数 (/)",
    "desc": "/ 左侧参数只能按位置传入，禁止用 key=val",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "param_kw_only",
    "nodeId": "k_py_n245",
    "label": "仅限关键字参数 (*)",
    "desc": "* 右侧参数必须使用 key=val 显式指定",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 208,
    "isContainer": false
  },
  {
    "id": "scope_local",
    "label": "L (Local 局部作用域)",
    "desc": "函数或类体内部可见的名字",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 251,
    "isContainer": false
  },
  {
    "id": "scope_enclosing",
    "label": "E (Enclosing 闭包作用域)",
    "desc": "外层嵌套函数的作用域（闭包环境）",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 281,
    "isContainer": false
  },
  {
    "id": "scope_global",
    "label": "G (Global 全局作用域)",
    "desc": "模块/文件级别的顶级作用域",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 311,
    "isContainer": false
  },
  {
    "id": "scope_builtin",
    "label": "B (Built-in 内置作用域)",
    "desc": "解释器内建全局命名空间",
    "kind": "function",
    "color": "#f59e0b",
    "x": 1240,
    "y": 341,
    "isContainer": false
  },
  {
    "id": "cat_tokens",
    "nodeId": "k_py_n011",
    "label": "Token",
    "desc": "词法记号 <Token类型, 属性值>：算术、比较、位运算、赋值、字面量与定界符号",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "op_add",
    "nodeId": "k_py_n012",
    "label": "+",
    "desc": "加法；正号；拼接序列",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "op_sub",
    "nodeId": "k_py_n013",
    "label": "-",
    "desc": "减法；负号",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "op_mul",
    "nodeId": "k_py_n014",
    "label": "*",
    "desc": "乘法；序列重复",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "op_div",
    "nodeId": "k_py_n015",
    "label": "/",
    "desc": "真除法，结果是浮点数",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "op_floordiv",
    "nodeId": "k_py_n016",
    "label": "//",
    "desc": "整除，向下取整",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 208,
    "isContainer": false
  },
  {
    "id": "op_mod",
    "nodeId": "k_py_n017",
    "label": "%",
    "desc": "取余",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 238,
    "isContainer": false
  },
  {
    "id": "op_pow",
    "nodeId": "k_py_n018",
    "label": "**",
    "desc": "乘方",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 268,
    "isContainer": false
  },
  {
    "id": "op_matmul",
    "nodeId": "k_py_n019",
    "label": "@",
    "desc": "矩阵乘法",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 297,
    "isContainer": false
  },
  {
    "id": "op_and",
    "nodeId": "k_py_n020",
    "label": "&",
    "desc": "按位与",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 327,
    "isContainer": false
  },
  {
    "id": "op_or",
    "nodeId": "k_py_n021",
    "label": "|",
    "desc": "按位或",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 357,
    "isContainer": false
  },
  {
    "id": "op_xor",
    "nodeId": "k_py_n022",
    "label": "^",
    "desc": "按位异或",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 387,
    "isContainer": false
  },
  {
    "id": "op_invert",
    "nodeId": "k_py_n023",
    "label": "~",
    "desc": "按位取反",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 417,
    "isContainer": false
  },
  {
    "id": "op_lshift",
    "nodeId": "k_py_n024",
    "label": "<<",
    "desc": "左移",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 88,
    "isContainer": false
  },
  {
    "id": "op_rshift",
    "nodeId": "k_py_n025",
    "label": ">>",
    "desc": "右移",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 118,
    "isContainer": false
  },
  {
    "id": "op_lt",
    "nodeId": "k_py_n026",
    "label": "<",
    "desc": "小于",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 148,
    "isContainer": false
  },
  {
    "id": "op_gt",
    "nodeId": "k_py_n027",
    "label": ">",
    "desc": "大于",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 178,
    "isContainer": false
  },
  {
    "id": "op_le",
    "nodeId": "k_py_n028",
    "label": "<=",
    "desc": "小于等于",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 208,
    "isContainer": false
  },
  {
    "id": "op_ge",
    "nodeId": "k_py_n029",
    "label": ">=",
    "desc": "大于等于",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 238,
    "isContainer": false
  },
  {
    "id": "op_eq",
    "nodeId": "k_py_n030",
    "label": "==",
    "desc": "相等",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 268,
    "isContainer": false
  },
  {
    "id": "op_ne",
    "nodeId": "k_py_n031",
    "label": "!=",
    "desc": "不相等",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 297,
    "isContainer": false
  },
  {
    "id": "op_walrus",
    "nodeId": "k_py_n032",
    "label": ":=",
    "desc": "在表达式里赋值",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 327,
    "isContainer": false
  },
  {
    "id": "op_not_in",
    "nodeId": "k_py_n033",
    "label": "not in",
    "desc": "成员测试取反",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 357,
    "isContainer": false
  },
  {
    "id": "op_is_not",
    "nodeId": "k_py_n034",
    "label": "is not",
    "desc": "身份比较取反",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 387,
    "isContainer": false
  },
  {
    "id": "op_assign",
    "nodeId": "k_py_n047",
    "label": "=",
    "desc": "赋值；参数里的关键字名值；f-string 的 {x=}",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 447,
    "isContainer": false
  },
  {
    "id": "op_iadd",
    "nodeId": "k_py_n049",
    "label": "+=",
    "desc": "增强赋值，触发 `__iadd__`，没有时退回 `__add__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 417,
    "isContainer": false
  },
  {
    "id": "op_isub",
    "nodeId": "k_py_n050",
    "label": "-=",
    "desc": "增强赋值，触发 `__isub__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 477,
    "isContainer": false
  },
  {
    "id": "op_imul",
    "nodeId": "k_py_n051",
    "label": "*=",
    "desc": "增强赋值，触发 `__imul__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 447,
    "isContainer": false
  },
  {
    "id": "op_idiv",
    "nodeId": "k_py_n052",
    "label": "/=",
    "desc": "增强赋值，触发 `__itruediv__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 507,
    "isContainer": false
  },
  {
    "id": "op_ifloordiv",
    "nodeId": "k_py_n053",
    "label": "//=",
    "desc": "增强赋值，触发 `__ifloordiv__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 477,
    "isContainer": false
  },
  {
    "id": "op_imod",
    "nodeId": "k_py_n054",
    "label": "%=",
    "desc": "增强赋值，触发 `__imod__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 537,
    "isContainer": false
  },
  {
    "id": "op_imatmul",
    "nodeId": "k_py_n055",
    "label": "@=",
    "desc": "增强赋值，触发 `__imatmul__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 507,
    "isContainer": false
  },
  {
    "id": "op_iand",
    "nodeId": "k_py_n056",
    "label": "&=",
    "desc": "增强赋值，触发 `__iand__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 567,
    "isContainer": false
  },
  {
    "id": "op_ior",
    "nodeId": "k_py_n057",
    "label": "|=",
    "desc": "增强赋值，触发 `__ior__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 537,
    "isContainer": false
  },
  {
    "id": "op_ixor",
    "nodeId": "k_py_n058",
    "label": "^=",
    "desc": "增强赋值，触发 `__ixor__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 597,
    "isContainer": false
  },
  {
    "id": "op_irshift",
    "nodeId": "k_py_n059",
    "label": ">>=",
    "desc": "增强赋值，触发 `__irshift__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 567,
    "isContainer": false
  },
  {
    "id": "op_ilshift",
    "nodeId": "k_py_n060",
    "label": "<<=",
    "desc": "增强赋值，触发 `__ilshift__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 627,
    "isContainer": false
  },
  {
    "id": "op_ipow",
    "nodeId": "k_py_n061",
    "label": "**=",
    "desc": "增强赋值，触发 `__ipow__`",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1550,
    "y": 597,
    "isContainer": false
  },
  {
    "id": "op_dot",
    "label": ".",
    "desc": "对象属性引用；点分模块名；句点记号",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1470,
    "y": 656,
    "isContainer": false
  },
  {
    "id": "token_name",
    "nodeId": "k_py_token_name",
    "label": "标识符 (Identifier)",
    "desc": "变量名 x、函数名、类名等自定义标识符号",
    "kind": "token",
    "color": "#06b6d4",
    "x": 2620,
    "y": 299,
    "parentId": "dim_grammar",
    "isContainer": false
  },
  {
    "id": "cat_lexical_analysis",
    "label": "词法分析",
    "desc": "将源程序字符流切分为 Token 序列的编译前端阶段",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1680,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "lex_lexer",
    "label": "词法分析器 (Lexer)",
    "desc": "扫描源码字符流，依据模式规则识别并输出 Token 流",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1680,
    "y": 102,
    "isContainer": false
  },
  {
    "id": "lex_pattern",
    "label": "模式 (Pattern)",
    "desc": "描述某类 Token 构成规则的正则表达式（如 [a-zA-Z_][a-zA-Z0-9_]*）",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 1830,
    "y": 40,
    "isContainer": false
  },
  {
    "id": "lex_lexeme",
    "label": "词素 (Lexeme)",
    "desc": "源码字符切片；可按文法角色、拼写固定性(封闭/开放)、编译去留等不同维度分类",
    "kind": "structure",
    "color": "#10b981",
    "x": 1830,
    "y": 102,
    "isContainer": false
  },
  {
    "id": "lex_symbol_table",
    "label": "符号表 (Symbol Table)",
    "desc": "记录标识符名称、类型与作用域等属性信息的全局索引表",
    "kind": "structure",
    "color": "#10b981",
    "x": 1830,
    "y": 176,
    "isContainer": false
  },
  {
    "id": "dim_grammar",
    "label": "语言规范分类 (5大类)",
    "desc": "从语言设计角度将词素与 Token 划分为关键字、标识符、字面量、运算符、分隔符",
    "kind": "type",
    "color": "#3b82f6",
    "x": 1680,
    "y": 258,
    "isContainer": true,
    "childrenIds": [
      "token_name",
      "lex_tok_literal",
      "lex_tok_operator",
      "lex_tok_delimiter"
    ]
  },
  {
    "id": "dim_tokenize",
    "label": "tokenize 输出枚举",
    "desc": "从 Python 词法扫描器实现角度输出的底层 Token 枚举与行结构虚拟记号",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1920,
    "y": 258,
    "isContainer": true,
    "childrenIds": [
      "tok_type_name",
      "tok_type_number",
      "tok_type_string",
      "tok_type_op",
      "tok_type_fstring",
      "tok_type_newline",
      "tok_type_indent",
      "tok_type_dedent",
      "tok_type_endmarker"
    ]
  },
  {
    "id": "lex_whitespace",
    "label": "空白 (Whitespace)",
    "desc": "空格、制表符与换行等空白词素：缩进参与语法，其余通常丢弃",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 1980,
    "y": 102,
    "isContainer": false
  },
  {
    "id": "lex_comment",
    "label": "注释 (Comment)",
    "desc": "以 # 开头至行尾的说明文本：编译器丢弃，格式化器/IDE 保留",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 1980,
    "y": 132,
    "isContainer": false
  },
  {
    "id": "lex_tok_literal",
    "label": "字面量 (Literal)",
    "desc": "固定值的直接表示，如 42、3.14、'hello'、True",
    "kind": "type",
    "color": "#3b82f6",
    "x": 2620,
    "y": 329,
    "parentId": "dim_grammar",
    "isContainer": false
  },
  {
    "id": "lex_tok_operator",
    "label": "运算符 (Operator)",
    "desc": "执行算术、比较、逻辑与赋值等运算的符号记号",
    "kind": "token",
    "color": "#06b6d4",
    "x": 2620,
    "y": 359,
    "parentId": "dim_grammar",
    "isContainer": false
  },
  {
    "id": "lex_tok_delimiter",
    "label": "界符 (Delimiter)",
    "desc": "分隔语法结构的定界符号，如 ()、{}、:、,、.",
    "kind": "token",
    "color": "#06b6d4",
    "x": 2620,
    "y": 389,
    "parentId": "dim_grammar",
    "isContainer": false
  },
  {
    "id": "tok_type_name",
    "label": "NAME",
    "desc": "tokenize 底层记号：同时涵盖标识符与关键字（Parser 查表区分）",
    "kind": "token",
    "color": "#06b6d4",
    "x": 3040,
    "y": 299,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_number",
    "label": "NUMBER",
    "desc": "tokenize 底层记号：涵盖整数、浮点、复数字面量",
    "kind": "token",
    "color": "#06b6d4",
    "x": 3040,
    "y": 329,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_string",
    "label": "STRING",
    "desc": "tokenize 底层记号：涵盖字符串与字节串；3.12+ f-string 独立拆分",
    "kind": "token",
    "color": "#06b6d4",
    "x": 3040,
    "y": 359,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_op",
    "label": "OP",
    "desc": "tokenize 底层记号：同时涵盖运算符与分隔符",
    "kind": "token",
    "color": "#06b6d4",
    "x": 3040,
    "y": 389,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_fstring",
    "label": "FSTRING_START/MIDDLE/END",
    "desc": "Python 3.12 (PEP 701) f-string 拆分记号，支持嵌套 {expr} 与引号复用",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 3040,
    "y": 418,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_newline",
    "label": "NEWLINE",
    "desc": "虚拟记号：一个逻辑行结束（隐式括号续接内不生成）",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 3040,
    "y": 448,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_indent",
    "label": "INDENT",
    "desc": "虚拟记号：缩进栈压栈，缩进增加一级",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 3040,
    "y": 478,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_dedent",
    "label": "DEDENT",
    "desc": "虚拟记号：缩进栈弹栈，缩进减少一级",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 3040,
    "y": 508,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "tok_type_endmarker",
    "label": "ENDMARKER",
    "desc": "虚拟记号：源文件扫描结束标记",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 3040,
    "y": 538,
    "parentId": "dim_tokenize",
    "isContainer": false
  },
  {
    "id": "domain_plt",
    "label": "编程语言理论 (PLT)",
    "desc": "研究词法文法、语法树、作用域绑定与求值语义的通用理论",
    "kind": "keyword",
    "color": "#ec4899",
    "x": 40,
    "y": -22,
    "isContainer": false
  },
  {
    "id": "domain_type_theory",
    "label": "类型理论",
    "desc": "通过静态/动态类型检查、子类型与多态约束数据行为",
    "kind": "type",
    "color": "#3b82f6",
    "x": 360,
    "y": -22,
    "isContainer": false
  },
  {
    "id": "domain_data_structures",
    "label": "数据结构",
    "desc": "序列、哈希映射、集合等基础数据组织与操作复杂度",
    "kind": "structure",
    "color": "#10b981",
    "x": 500,
    "y": -22,
    "isContainer": false
  },
  {
    "id": "domain_protocol",
    "label": "协议抽象",
    "desc": "以魔术方法契约与接口约定（迭代、序列、上下文管理等）驱动多态行为",
    "kind": "model",
    "color": "#8b5cf6",
    "x": 680,
    "y": -22,
    "isContainer": false
  },
  {
    "id": "domain_fp",
    "label": "函数式编程",
    "desc": "一等函数、高阶组合、不可变性与惰性求值范式",
    "kind": "mechanism",
    "color": "#f59e0b",
    "x": 1080,
    "y": -22,
    "isContainer": false
  },
  {
    "id": "domain_memory",
    "label": "内存管理",
    "desc": "对象内存布局、引用计数、垃圾回收与资源清理",
    "kind": "structure",
    "color": "#10b981",
    "x": 1240,
    "y": -22,
    "isContainer": false
  },
  {
    "id": "domain_compiler",
    "label": "编译原理",
    "desc": "从词法分析、AST 解析、符号表到字节码生成的编译管线",
    "kind": "token",
    "color": "#06b6d4",
    "x": 1680,
    "y": -22,
    "isContainer": false
  }
];

export const PYTHON_CORE_ONTOLOGY_CONNECTIONS: BlockConnection[] = [
  {
    "id": "conn_cat_kw_kw_if",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_if",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_elif",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_elif",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_else",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_else",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_match",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_match",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_case",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_case",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_def",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_def",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_return",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_return",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_lambda",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_lambda",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_yield",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_yield",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_class",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_class",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_del",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_del",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_try",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_try",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_except",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_except",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_finally",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_finally",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_raise",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_raise",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_assert",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_assert",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_global",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_global",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_nonlocal",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_nonlocal",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_for",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_for",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_while",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_while",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_break",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_break",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_continue",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_continue",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_pass",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_pass",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_import",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_import",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_from",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_from",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_as",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_as",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_with",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_with",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_async",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_async",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_await",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_await",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_and",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_and",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_or",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_or",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_not",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_not",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_in",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_in",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_is",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_is",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_True",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_True",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_False",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_False",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_None",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_None",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_soft_underscore",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_soft_underscore",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_soft_type",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_soft_type",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_kw_kw_soft_lazy",
    "sourceBlockId": "cat_keywords",
    "targetBlockId": "kw_soft_lazy",
    "label": "关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_cat_type_type_int",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_int",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_float",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_float",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_complex",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_complex",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_bool",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_bool",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_set",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_set",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_frozenset",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_frozenset",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_dict",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_dict",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_str",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_str",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_bytes",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_bytes",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_bytearray",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_bytearray",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_list",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_list",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_tuple",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_tuple",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_range",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_range",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_NoneType",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_NoneType",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_slice",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_slice",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_object",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_object",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_type_type_type",
    "sourceBlockId": "cat_builtin_types",
    "targetBlockId": "type_type",
    "label": "数据类型",
    "color": "#3b82f6"
  },
  {
    "id": "conn_cat_token_op_sub",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_sub",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_mul",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_mul",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_div",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_div",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_floordiv",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_floordiv",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_mod",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_mod",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_pow",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_pow",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_matmul",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_matmul",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_and",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_and",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_or",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_or",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_xor",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_xor",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_invert",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_invert",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_lshift",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_lshift",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_rshift",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_rshift",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_lt",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_lt",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_gt",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_gt",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_le",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_le",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ge",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ge",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_eq",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_eq",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ne",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ne",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_walrus",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_walrus",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_not_in",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_not_in",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_is_not",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_is_not",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_assign",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_assign",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_iadd",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_iadd",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_isub",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_isub",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_imul",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_imul",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_idiv",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_idiv",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ifloordiv",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ifloordiv",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_imod",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_imod",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_imatmul",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_imatmul",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_iand",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_iand",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ior",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ior",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ixor",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ixor",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_irshift",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_irshift",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ilshift",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ilshift",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_token_op_ipow",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "op_ipow",
    "label": "token",
    "color": "#06b6d4"
  },
  {
    "id": "conn_cat_oop_class",
    "sourceBlockId": "cat_data_model",
    "targetBlockId": "oop_class",
    "label": "类定义",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_cat_oop_method",
    "sourceBlockId": "cat_data_model",
    "targetBlockId": "oop_method",
    "label": "方法体系",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_instance",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_instance",
    "label": "实例化",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_attribute",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_attribute",
    "label": "包含属性",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_method",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_method",
    "label": "包含方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_instance_identity",
    "sourceBlockId": "oop_instance",
    "targetBlockId": "model_identity",
    "label": "身份 (id)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_instance_type",
    "sourceBlockId": "oop_instance",
    "targetBlockId": "model_type",
    "label": "类型 (type)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_instance_value",
    "sourceBlockId": "oop_instance",
    "targetBlockId": "model_value",
    "label": "值 (value)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_method_instance",
    "sourceBlockId": "oop_method",
    "targetBlockId": "method_instance",
    "label": "实例方法 (self)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_method_class",
    "sourceBlockId": "oop_method",
    "targetBlockId": "method_class",
    "label": "类方法 (@classmethod)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_method_static",
    "sourceBlockId": "oop_method",
    "targetBlockId": "method_static",
    "label": "静态方法 (@staticmethod)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_method_init",
    "sourceBlockId": "oop_method",
    "targetBlockId": "method_init",
    "label": "构造初始化 (__init__)",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_method_magic",
    "sourceBlockId": "oop_method",
    "targetBlockId": "method_magic",
    "label": "魔术协议",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_new",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_new",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_del",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_del",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_str",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_str",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_repr",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_repr",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_len",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_len",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_getitem",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_getitem",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_setitem",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_setitem",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_iter",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_iter",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_next",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_next",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_enter",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_enter",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_exit",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_exit",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_call",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_call",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_getattr",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_getattr",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_magic_magic_setattr",
    "sourceBlockId": "method_magic",
    "targetBlockId": "magic_setattr",
    "label": "协议方法",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_cat_func_function",
    "sourceBlockId": "cat_functions_scope",
    "targetBlockId": "func_function",
    "label": "函数定义",
    "color": "#f59e0b"
  },
  {
    "id": "conn_cat_func_param",
    "sourceBlockId": "cat_functions_scope",
    "targetBlockId": "func_param",
    "label": "形参体系",
    "color": "#f59e0b"
  },
  {
    "id": "conn_cat_func_return",
    "sourceBlockId": "cat_functions_scope",
    "targetBlockId": "func_return",
    "label": "返回值",
    "color": "#f59e0b"
  },
  {
    "id": "conn_cat_func_scope",
    "sourceBlockId": "cat_functions_scope",
    "targetBlockId": "func_scope",
    "label": "作用域闭包",
    "color": "#f59e0b"
  },
  {
    "id": "conn_func_param",
    "sourceBlockId": "func_function",
    "targetBlockId": "func_param",
    "label": "声明形参",
    "color": "#f59e0b"
  },
  {
    "id": "conn_func_return",
    "sourceBlockId": "func_function",
    "targetBlockId": "func_return",
    "label": "产出返回值",
    "color": "#f59e0b"
  },
  {
    "id": "conn_func_argument",
    "sourceBlockId": "func_function",
    "targetBlockId": "func_argument",
    "label": "接收实参",
    "color": "#f59e0b"
  },
  {
    "id": "conn_func_scope",
    "sourceBlockId": "func_function",
    "targetBlockId": "func_scope",
    "label": "执行作用域",
    "color": "#f59e0b"
  },
  {
    "id": "conn_func_generator",
    "sourceBlockId": "func_function",
    "targetBlockId": "mech_generator",
    "label": "生成器 (yield)",
    "color": "#f59e0b"
  },
  {
    "id": "conn_param_args",
    "sourceBlockId": "func_param",
    "targetBlockId": "param_args",
    "label": "*args",
    "color": "#f59e0b"
  },
  {
    "id": "conn_param_kwargs",
    "sourceBlockId": "func_param",
    "targetBlockId": "param_kwargs",
    "label": "**kwargs",
    "color": "#f59e0b"
  },
  {
    "id": "conn_param_default",
    "sourceBlockId": "func_param",
    "targetBlockId": "param_default",
    "label": "默认值",
    "color": "#f59e0b"
  },
  {
    "id": "conn_param_pos_only",
    "sourceBlockId": "func_param",
    "targetBlockId": "param_pos_only",
    "label": "仅限位置 (/)",
    "color": "#f59e0b"
  },
  {
    "id": "conn_param_kw_only",
    "sourceBlockId": "func_param",
    "targetBlockId": "param_kw_only",
    "label": "仅限关键字 (*)",
    "color": "#f59e0b"
  },
  {
    "id": "conn_scope_local",
    "sourceBlockId": "func_scope",
    "targetBlockId": "scope_local",
    "label": "Local 作用域",
    "color": "#f59e0b"
  },
  {
    "id": "conn_scope_enclosing",
    "sourceBlockId": "func_scope",
    "targetBlockId": "scope_enclosing",
    "label": "Enclosing 作用域",
    "color": "#f59e0b"
  },
  {
    "id": "conn_scope_global",
    "sourceBlockId": "func_scope",
    "targetBlockId": "scope_global",
    "label": "Global 作用域",
    "color": "#f59e0b"
  },
  {
    "id": "conn_scope_builtin",
    "sourceBlockId": "func_scope",
    "targetBlockId": "scope_builtin",
    "label": "Built-in 作用域",
    "color": "#f59e0b"
  },
  {
    "id": "conn_method_to_param",
    "sourceBlockId": "oop_method",
    "targetBlockId": "func_param",
    "label": "方法形参契约",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_method_to_return",
    "sourceBlockId": "oop_method",
    "targetBlockId": "func_return",
    "label": "方法返回值契约",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_kw_class_oop_class",
    "sourceBlockId": "kw_class",
    "targetBlockId": "oop_class",
    "label": "class 关键字定义类",
    "color": "#ec4899"
  },
  {
    "id": "conn_kw_def_func_function",
    "sourceBlockId": "kw_def",
    "targetBlockId": "func_function",
    "label": "def 关键字定义函数",
    "color": "#ec4899"
  },
  {
    "id": "conn_kw_def_oop_method",
    "sourceBlockId": "kw_def",
    "targetBlockId": "oop_method",
    "label": "def 关键字定义方法",
    "color": "#ec4899"
  },
  {
    "id": "conn_kw_return_func_return",
    "sourceBlockId": "kw_return",
    "targetBlockId": "func_return",
    "label": "return 导出返回值",
    "color": "#ec4899"
  },
  {
    "id": "conn_token_dot_oop_attr",
    "sourceBlockId": "op_dot",
    "targetBlockId": "oop_attribute",
    "label": ". 访问属性",
    "color": "#06b6d4"
  },
  {
    "id": "conn_token_dot_oop_method",
    "sourceBlockId": "op_dot",
    "targetBlockId": "oop_method",
    "label": ". 调用方法",
    "color": "#06b6d4"
  },
  {
    "id": "conn_lex_cat_to_lexer",
    "sourceBlockId": "cat_lexical_analysis",
    "targetBlockId": "lex_lexer",
    "label": "核心执行组件",
    "color": "#06b6d4"
  },
  {
    "id": "conn_lex_lexer_to_tokens",
    "sourceBlockId": "lex_lexer",
    "targetBlockId": "cat_tokens",
    "label": "切分输出 Token 流",
    "color": "#06b6d4"
  },
  {
    "id": "conn_lex_pattern_to_lexer",
    "sourceBlockId": "lex_pattern",
    "targetBlockId": "lex_lexer",
    "label": "正则规则驱动匹配",
    "color": "#f59e0b"
  },
  {
    "id": "conn_lex_lexer_to_lexeme",
    "sourceBlockId": "lex_lexer",
    "targetBlockId": "lex_lexeme",
    "label": "切分匹配字符序列",
    "color": "#10b981"
  },
  {
    "id": "conn_lex_tokens_to_dim_grammar",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "dim_grammar",
    "label": "按语言规范划分",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_tokens_to_dim_tokenize",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "dim_tokenize",
    "label": "按 tokenize 实现划分",
    "color": "#06b6d4"
  },
  {
    "id": "conn_lex_dim_grammar_to_kw",
    "sourceBlockId": "dim_grammar",
    "targetBlockId": "cat_keywords",
    "label": "包含关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_lex_lexeme_to_whitespace",
    "sourceBlockId": "lex_lexeme",
    "targetBlockId": "lex_whitespace",
    "label": "空白词素",
    "color": "#f59e0b"
  },
  {
    "id": "conn_lex_lexeme_to_comment",
    "sourceBlockId": "lex_lexeme",
    "targetBlockId": "lex_comment",
    "label": "注释词素",
    "color": "#f59e0b"
  },
  {
    "id": "conn_lex_ident_to_symbol_table",
    "sourceBlockId": "token_name",
    "targetBlockId": "lex_symbol_table",
    "label": "登记标识符条目",
    "color": "#10b981"
  },
  {
    "id": "conn_lex_tokens_to_symbol_table",
    "sourceBlockId": "cat_tokens",
    "targetBlockId": "lex_symbol_table",
    "label": "属性值指向符号表",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_lex_literal_to_int",
    "sourceBlockId": "lex_tok_literal",
    "targetBlockId": "type_int",
    "label": "NUMBER (整数字面量 0b/0o/0x/_)",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_literal_to_float",
    "sourceBlockId": "lex_tok_literal",
    "targetBlockId": "type_float",
    "label": "NUMBER (浮点字面量 e/E)",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_literal_to_complex",
    "sourceBlockId": "lex_tok_literal",
    "targetBlockId": "type_complex",
    "label": "NUMBER (复数字面量 j/J)",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_literal_to_str",
    "sourceBlockId": "lex_tok_literal",
    "targetBlockId": "type_str",
    "label": "STRING (字符串字面量)",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_literal_to_bytes",
    "sourceBlockId": "lex_tok_literal",
    "targetBlockId": "type_bytes",
    "label": "STRING (字节串字面量 b'...')",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_literal_to_bool",
    "sourceBlockId": "lex_tok_literal",
    "targetBlockId": "type_bool",
    "label": "LITERAL (布尔字面量)",
    "color": "#3b82f6"
  },
  {
    "id": "conn_lex_operator_to_add",
    "sourceBlockId": "lex_tok_operator",
    "targetBlockId": "op_add",
    "label": "算术运算符示例",
    "color": "#06b6d4"
  },
  {
    "id": "conn_lex_delimiter_to_dot",
    "sourceBlockId": "lex_tok_delimiter",
    "targetBlockId": "op_dot",
    "label": "属性访问界符示例",
    "color": "#06b6d4"
  },
  {
    "id": "conn_lex_ident_to_class",
    "sourceBlockId": "token_name",
    "targetBlockId": "oop_class",
    "label": "命名类标识符",
    "color": "#10b981"
  },
  {
    "id": "conn_lex_ident_to_func",
    "sourceBlockId": "token_name",
    "targetBlockId": "func_function",
    "label": "命名函数标识符",
    "color": "#10b981"
  },
  {
    "id": "conn_lex_pattern_to_lexeme",
    "sourceBlockId": "lex_pattern",
    "targetBlockId": "lex_lexeme",
    "label": "模式匹配词素",
    "color": "#f59e0b"
  },
  {
    "id": "conn_lex_lexeme_to_tokens",
    "sourceBlockId": "lex_lexeme",
    "targetBlockId": "cat_tokens",
    "label": "归类为 Token",
    "color": "#10b981"
  },
  {
    "id": "conn_tok_name_to_ident",
    "sourceBlockId": "tok_type_name",
    "targetBlockId": "token_name",
    "label": "涵盖标识符",
    "color": "#06b6d4"
  },
  {
    "id": "conn_tok_name_to_kw",
    "sourceBlockId": "tok_type_name",
    "targetBlockId": "cat_keywords",
    "label": "涵盖关键字",
    "color": "#ec4899"
  },
  {
    "id": "conn_tok_number_to_literal",
    "sourceBlockId": "tok_type_number",
    "targetBlockId": "lex_tok_literal",
    "label": "涵盖数字字面量",
    "color": "#3b82f6"
  },
  {
    "id": "conn_tok_string_to_literal",
    "sourceBlockId": "tok_type_string",
    "targetBlockId": "lex_tok_literal",
    "label": "涵盖字符串/字节串",
    "color": "#3b82f6"
  },
  {
    "id": "conn_tok_fstring_to_string",
    "sourceBlockId": "tok_type_fstring",
    "targetBlockId": "tok_type_string",
    "label": "3.12+ 拆分自 STRING",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_tok_op_to_operator",
    "sourceBlockId": "tok_type_op",
    "targetBlockId": "lex_tok_operator",
    "label": "涵盖运算符",
    "color": "#06b6d4"
  },
  {
    "id": "conn_tok_op_to_delimiter",
    "sourceBlockId": "tok_type_op",
    "targetBlockId": "lex_tok_delimiter",
    "label": "涵盖分隔符",
    "color": "#06b6d4"
  },
  {
    "id": "conn_domain_plt_keywords",
    "sourceBlockId": "domain_plt",
    "targetBlockId": "cat_keywords",
    "label": "定义语法骨架",
    "color": "#ec4899"
  },
  {
    "id": "conn_domain_plt_tokens",
    "sourceBlockId": "domain_plt",
    "targetBlockId": "cat_tokens",
    "label": "定义词法单元",
    "color": "#ec4899"
  },
  {
    "id": "conn_domain_plt_scope",
    "sourceBlockId": "domain_plt",
    "targetBlockId": "cat_functions_scope",
    "label": "定义作用域语义",
    "color": "#ec4899"
  },
  {
    "id": "conn_domain_type_builtins",
    "sourceBlockId": "domain_type_theory",
    "targetBlockId": "cat_builtin_types",
    "label": "约束类型行为",
    "color": "#3b82f6"
  },
  {
    "id": "conn_domain_type_metaclass",
    "sourceBlockId": "domain_type_theory",
    "targetBlockId": "type_type",
    "label": "类型与元类系统",
    "color": "#3b82f6"
  },
  {
    "id": "conn_domain_ds_list",
    "sourceBlockId": "domain_data_structures",
    "targetBlockId": "type_list",
    "label": "动态数组实现",
    "color": "#10b981"
  },
  {
    "id": "conn_domain_ds_dict",
    "sourceBlockId": "domain_data_structures",
    "targetBlockId": "type_dict",
    "label": "哈希映射实现",
    "color": "#10b981"
  },
  {
    "id": "conn_domain_ds_set",
    "sourceBlockId": "domain_data_structures",
    "targetBlockId": "type_set",
    "label": "哈希集合实现",
    "color": "#10b981"
  },
  {
    "id": "conn_domain_protocol_datamodel",
    "sourceBlockId": "domain_protocol",
    "targetBlockId": "cat_data_model",
    "label": "魔术方法协议",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_domain_protocol_with",
    "sourceBlockId": "domain_protocol",
    "targetBlockId": "kw_with",
    "label": "上下文管理协议",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_domain_fp_functions",
    "sourceBlockId": "domain_fp",
    "targetBlockId": "cat_functions_scope",
    "label": "一等函数与闭包",
    "color": "#f59e0b"
  },
  {
    "id": "conn_domain_fp_lambda",
    "sourceBlockId": "domain_fp",
    "targetBlockId": "kw_lambda",
    "label": "匿名函数原语",
    "color": "#f59e0b"
  },
  {
    "id": "conn_domain_memory_datamodel",
    "sourceBlockId": "domain_memory",
    "targetBlockId": "cat_data_model",
    "label": "对象内存与引用计数",
    "color": "#10b981"
  },
  {
    "id": "conn_domain_memory_with",
    "sourceBlockId": "domain_memory",
    "targetBlockId": "kw_with",
    "label": "确定性资源清理",
    "color": "#10b981"
  },
  {
    "id": "conn_domain_compiler_lex",
    "sourceBlockId": "domain_compiler",
    "targetBlockId": "cat_lexical_analysis",
    "label": "前端第一阶段",
    "color": "#06b6d4"
  },
  {
    "id": "conn_domain_compiler_symtab",
    "sourceBlockId": "domain_compiler",
    "targetBlockId": "lex_symbol_table",
    "label": "维护符号表",
    "color": "#06b6d4"
  },
  {
    "id": "conn_oop_class_inheritance",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_inheritance",
    "label": "支持类继承",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_inheritance_multi",
    "sourceBlockId": "oop_inheritance",
    "targetBlockId": "oop_multi_inheritance",
    "label": "多基类扩展",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_multi_mro",
    "sourceBlockId": "oop_multi_inheritance",
    "targetBlockId": "oop_mro",
    "label": "C3 线性化顺序",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_func_enclosing_closure",
    "sourceBlockId": "scope_enclosing",
    "targetBlockId": "func_closure",
    "label": "捕获外层变量",
    "color": "#f59e0b"
  },
  {
    "id": "conn_oop_mro_super",
    "sourceBlockId": "oop_mro",
    "targetBlockId": "oop_super",
    "label": "沿 MRO 查找",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_cat_duck",
    "sourceBlockId": "cat_data_model",
    "targetBlockId": "oop_duck_typing",
    "label": "动态多态风格",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_cat_abc",
    "sourceBlockId": "cat_data_model",
    "targetBlockId": "oop_abc",
    "label": "显式接口约束",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_attr_dict",
    "sourceBlockId": "oop_attribute",
    "targetBlockId": "oop_dict",
    "label": "默认存储字典",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_attr_slots",
    "sourceBlockId": "oop_attribute",
    "targetBlockId": "oop_slots",
    "label": "固定槽位优化",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_attr_descriptor",
    "sourceBlockId": "oop_attribute",
    "targetBlockId": "oop_descriptor",
    "label": "拦截属性访问",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_descriptor_property",
    "sourceBlockId": "oop_descriptor",
    "targetBlockId": "oop_property",
    "label": "封装为受控属性",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_metaclass",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_metaclass",
    "label": "由元类创建",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_metaclass_type",
    "sourceBlockId": "oop_metaclass",
    "targetBlockId": "type_type",
    "label": "默认元类为 type",
    "color": "#3b82f6"
  },
  {
    "id": "conn_oop_class_init_subclass",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_init_subclass",
    "label": "子类定义钩子",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_attr_mangling",
    "sourceBlockId": "oop_attribute",
    "targetBlockId": "oop_name_mangling",
    "label": "私有名称改写",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_dataclass",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_dataclass",
    "label": "数据类语法糖",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_enum",
    "sourceBlockId": "oop_class",
    "targetBlockId": "oop_enum",
    "label": "枚举类派生",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_oop_class_object",
    "sourceBlockId": "oop_class",
    "targetBlockId": "type_object",
    "label": "终极基类 object",
    "color": "#3b82f6"
  },
  {
    "id": "conn_domain_protocol_descriptor",
    "sourceBlockId": "domain_protocol",
    "targetBlockId": "oop_descriptor",
    "label": "描述符协议",
    "color": "#8b5cf6"
  },
  {
    "id": "conn_domain_protocol_abc",
    "sourceBlockId": "domain_protocol",
    "targetBlockId": "oop_abc",
    "label": "抽象接口契约",
    "color": "#8b5cf6"
  }
];
