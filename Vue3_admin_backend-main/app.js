require('dotenv').config();
const createError = require('http-errors');
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const logger = require('morgan');
const cors = require('cors');
const { behaviorCollector } = require('./src/middlewares/behavior-collector');
const { startBehaviorProfileCron } = require('./src/services/behavior-profile.service');
const { startDataLifecycleCron } = require('./src/services/data-lifecycle.service');

// 引入路由
const authRouter = require('./Control/auth');
const trademarkRouter=require('./Control/productControl/trademarkControl')
const arrtRouter=require('./Control/productControl/attrControl')
const userRouter=require('./Control/aclControl/userControl')
const roleRouter=require('./Control/aclControl/roleControl')
const permissionRouter=require('./Control/aclControl/permissionControl')
const skuControlRouter=require('./Control/productControl/skuControl')
const spuControlRouter=require('./Control/productControl/spuControl')
const securityRouter = require('./src/routes/security.routes')
const dashboardRouter = require('./src/routes/dashboard.routes')
const screenRouter = require('./src/routes/screen.routes')
const app = express();
// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(logger('dev'));
app.use(cors({
  origin: true,
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());


// 统一响应格式中间件
const responseMiddleware = require('./utils/response');
app.use(responseMiddleware);
app.use(behaviorCollector());

app.use(express.static(path.join(__dirname, 'public')));
  // 添加 static 目录的静态文件访问
  app.use('/static', express.static(path.join(__dirname, 'static')));
  // 添加兼容路由，处理旧的/api/static路径
  app.use('/api/static', express.static(path.join(__dirname, 'static')));

// 启动行为画像每日更新任务（测试环境不启动，避免 Jest 挂起）
if (process.env.NODE_ENV !== 'test') {
  startBehaviorProfileCron();
  // 启动数据生命周期管理任务（每日凌晨3点）
  startDataLifecycleCron();
}

// 挂载路由
app.use(authRouter);
app.use(trademarkRouter)
app.use(arrtRouter)
app.use(userRouter)
app.use(roleRouter)
app.use(permissionRouter)
app.use(skuControlRouter)
app.use(spuControlRouter)
app.use(securityRouter)
app.use(dashboardRouter)
app.use(screenRouter)
// catch 404 and forward to error handler
app.use(function(req, res, next) {
  next(createError(404));
});

// error handler
app.use(function(err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.render('error');
});

module.exports = app;
